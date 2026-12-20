import { and, eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { defineHandler } from '@/zero/server'
import { uploadFiles, uploadFileRowSchema } from '../../../../../db/schema'
import { uploadResourcePolicy } from '../../../../../uploads/content-policy'
import {
  uploadPathSchema,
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
} from '../../../../../uploads/api-shared-routes'

export { handleUploadError as onError } from '../../../../../uploads/api-shared-routes'

export default defineHandler({ param: uploadPathSchema })(async (
  c,
  { param },
) => {
  const row = await deployment(c, param.id)
  if (row.state !== 'ready') fail(409, 'Deployment is not ready')
  const path = c.req.path.slice(
    c.req.path.indexOf('/content/') + '/content/'.length,
  )
  const file = await drizzle(c.env.DB)
    .select()
    .from(uploadFiles)
    .where(
      and(
        eq(uploadFiles.deployment_id, row.id),
        eq(uploadFiles.path, decodeURIComponent(path ?? '')),
      ),
    )
    .get()
    .then((result) => uploadFileRowSchema.optional().parse(result))
  if (!file?.object_key) fail(404, 'File not found')
  const object = await c.env.UPLOADS.get(file.object_key)
  if (!object) fail(404, 'Stored file not found')
  return new Response(object.body, {
    headers: {
      'Content-Type': file.media_type,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': `sandbox; ${uploadResourcePolicy}`,
      'Content-Disposition': 'inline',
    },
  })
})
