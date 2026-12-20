import { and, eq, exists, gt, isNull, lte, or } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { defineHandler } from '@/zero/server'
import { z } from 'zod'
import {
  deployments,
  uploadFiles,
  uploadFileRowSchema,
} from '../../../../../db/schema'
import {
  uploadPathSchema,
  receivedSchema,
  deployment,
  UploadContext,
  sha256,
  bearer,
  fail,
  UploadStatus,
  UploadErrorCode,
  UploadError,
  now,
  failSession,
  sessionErrors,
  uploadingOwner,
  UploadScope,
  isActiveAuthor,
  failClosedDeck,
  assertWritable,
  uploadLimits,
  failRefusedWrite,
  readDeployment,
  readBounded,
  holdsLease,
} from '../../../../../uploads/api-shared-routes'

export { handleUploadError as onError } from '../../../../../uploads/api-shared-routes'

export default defineHandler({
  param: uploadPathSchema.extend({ fileId: z.string() }),
  response: receivedSchema,
})(async (c, { param }) => {
  const row = await deployment(c, param.id)
  assertWritable(row)
  const db = drizzle(c.env.DB)
  const file = await db
    .select()
    .from(uploadFiles)
    .where(
      and(
        eq(uploadFiles.deployment_id, row.id),
        eq(uploadFiles.id, param.fileId),
      ),
    )
    .get()
    .then((result) => uploadFileRowSchema.optional().parse(result))
  if (!file) fail(404, 'Unknown upload file')
  if (file.object_key) return { received: true as const, id: file.id }
  const lease = crypto.randomUUID()
  const leaseSeconds = uploadLimits(c).receiveLeaseSeconds
  const acquired = await db
    .update(deployments)
    .set({ lease_id: lease, lease_until: now() + leaseSeconds })
    .where(
      and(
        eq(deployments.id, row.id),
        eq(deployments.state, 'uploading'),
        gt(deployments.expires_at, now()),
        or(isNull(deployments.lease_id), lte(deployments.lease_until, now())),
      ),
    )
    .run()
  if (!acquired.meta.changes)
    await failRefusedWrite(c, row.id, 'Another file is being received; retry')
  const key = `${row.id}/${file.id}/${lease}`
  try {
    const bytes = await readBounded(c.req.raw, file.size)
    if (bytes.byteLength !== file.size || (await sha256(bytes)) !== file.sha256)
      fail(400, 'File size or SHA-256 mismatch')
    // Cleanup expires sessions by dropping their lease, and sweeps a prefix
    // only after the longest lease. Checking the lease right before writing
    // keeps a stalled receive from adding an object after that sweep.
    if (!(await holdsLease(c, row.id, lease)))
      await failRefusedWrite(c, row.id, 'Receive lease expired; retry')
    await c.env.UPLOADS.put(key, bytes, {
      httpMetadata: { contentType: file.media_type },
      // R2 rejects the write if the stored bytes differ, and keeps the
      // checksum so finalize can verify the object later.
      sha256: file.sha256,
    })
    const stored = await db
      .update(uploadFiles)
      .set({ object_key: key })
      .where(
        and(
          eq(uploadFiles.deployment_id, row.id),
          eq(uploadFiles.id, file.id),
          exists(
            db
              .select({ id: deployments.id })
              .from(deployments)
              .where(
                and(
                  eq(deployments.id, row.id),
                  eq(deployments.state, 'uploading'),
                  eq(deployments.lease_id, lease),
                  gt(deployments.lease_until, now()),
                  gt(deployments.expires_at, now()),
                ),
              ),
          ),
        ),
      )
      .run()
    if (!stored.meta.changes) {
      await c.env.UPLOADS.delete(key)
      await failRefusedWrite(c, row.id, 'Receive lease expired; retry')
    }
    return { received: true as const, id: file.id }
  } finally {
    await db
      .update(deployments)
      .set({ lease_id: null, lease_until: null })
      .where(and(eq(deployments.id, row.id), eq(deployments.lease_id, lease)))
      .run()
  }
})
