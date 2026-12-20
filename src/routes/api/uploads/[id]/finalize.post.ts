import { and, eq, exists, gt, isNull, lte, notExists, or } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { defineHandler } from '@/zero/server'
import { HTTPException } from 'hono/http-exception'
import { deployments, uploadFiles } from '../../../../db/schema'
import { recordCitations } from '../../../../citations/citation-store'
import { record } from '../../../../metrics/record-routes'
import {
  uploadPathSchema,
  receiptSchema,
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
  receipt,
  files,
  assertWritable,
  unverifiedFiles,
  checkReceivedFiles,
  headObject,
  readDeployment,
  readEntryText,
  NO_ENTRY_TEXT,
  uploadedPath,
  failRefusedWrite,
} from '../../../../uploads/api-shared-routes'

export { handleUploadError as onError } from '../../../../uploads/api-shared-routes'

export default defineHandler({
  param: uploadPathSchema,
  response: receiptSchema,
})(async (c, { param }) => {
  const row = await deployment(c, param.id)
  if (row.state === 'ready') return receipt(c, row)
  assertWritable(row)
  const missing = await unverifiedFiles(c, row.id)
  if (missing.length) {
    // A concurrent finalize may have made the deployment ready meanwhile.
    const current = await readDeployment(c, row.id)
    if (current?.state === 'ready') return receipt(c, current)
    throw new HTTPException(409, {
      res: c.json(
        {
          error: 'Files are missing',
          code: 'files_missing',
          missing: missing.map((file) => file.path),
        },
        409,
      ),
    })
  }
  const entryText = await readEntryText(c, row.id)
  // Before the deployment is ready, so a retried finalize records them too.
  const cited = await recordCitations(c.env, row.id)
  const db = drizzle(c.env.DB)
  const result = await db
    .update(deployments)
    .set({ state: 'ready', ready_at: now(), ...entryText })
    .where(
      and(
        eq(deployments.id, row.id),
        eq(deployments.state, 'uploading'),
        gt(deployments.expires_at, now()),
        or(isNull(deployments.lease_id), lte(deployments.lease_until, now())),
        exists(
          db
            .select({ id: uploadFiles.id })
            .from(uploadFiles)
            .where(
              and(
                eq(uploadFiles.deployment_id, row.id),
                eq(uploadFiles.path, 'index.html'),
              ),
            ),
        ),
        notExists(
          db
            .select({ id: uploadFiles.id })
            .from(uploadFiles)
            .where(
              and(
                eq(uploadFiles.deployment_id, row.id),
                isNull(uploadFiles.object_key),
              ),
            ),
        ),
      ),
    )
    .run()
  const ready = await readDeployment(c, row.id)
  // Only the request that made the version ready counts it.
  if (ready?.state === 'ready' && result.meta.changes) {
    if (row.deck_id)
      record(c.env, {
        name: 'upload_finished',
        source: row.source,
        deckId: row.deck_id,
      })
    if (cited > 0) record(c.env, { name: 'citation_made' })
  }
  // A concurrent finalize may have won; its result is this one's too.
  if (ready?.state === 'ready') return receipt(c, ready)
  if (!result.meta.changes)
    await failRefusedWrite(c, row.id, 'Upload is in progress; retry finalize')
  throw new Error('Ready deployment disappeared')
})
