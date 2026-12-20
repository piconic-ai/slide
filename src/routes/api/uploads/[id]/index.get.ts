import { defineHandler } from '@/zero/server'
import {
  uploadPathSchema,
  receiptSchema,
  receipt,
  UploadScope,
  files,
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
  isActiveAuthor,
  failClosedDeck,
} from '../../../../uploads/api-shared-routes'

export { handleUploadError as onError } from '../../../../uploads/api-shared-routes'

export default defineHandler({
  param: uploadPathSchema,
  response: receiptSchema,
})(async (c, { param }) => receipt(c, await deployment(c, param.id)))
