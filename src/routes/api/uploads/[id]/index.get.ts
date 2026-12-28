import { defineHandler } from '@/zero/server'
import {
  uploadPathSchema,
  receiptSchema,
  receipt,
  deployment,
} from '../../../../uploads/api-shared-routes'

export { handleUploadError as onError } from '../../../../uploads/api-shared-routes'

export default defineHandler({
  param: uploadPathSchema,
  response: receiptSchema,
})(async (c, { param }) => receipt(c, await deployment(c, param.id)))
