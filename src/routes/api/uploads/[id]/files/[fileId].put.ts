import { defineHandler } from '@/zero/server'
import { z } from 'zod'
import {
  uploadPathSchema,
  receivedSchema,
  receiveFile,
} from '../../../../../uploads/api-shared-routes'

export { handleUploadError as onError } from '../../../../../uploads/api-shared-routes'

export default defineHandler({
  param: uploadPathSchema.extend({ fileId: z.string() }),
  response: receivedSchema,
})((c, { param }) => receiveFile(c, param))
