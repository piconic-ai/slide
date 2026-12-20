import { defineHandler } from '@/zero/server'
import {
  uploadPathSchema,
  receiptSchema,
  finalizeUpload,
} from '../../../../uploads/api-shared-routes'

export { handleUploadError as onError } from '../../../../uploads/api-shared-routes'

export default defineHandler({
  param: uploadPathSchema,
  response: receiptSchema,
})((c, { param }) => finalizeUpload(c, param))
