import { defineHandler } from '@/zero/server'
import {
  uploadPathSchema,
  serveContent,
} from '../../../../../uploads/api-shared-routes'

export { handleUploadError as onError } from '../../../../../uploads/api-shared-routes'

export default defineHandler({ param: uploadPathSchema })((c, { param }) =>
  serveContent(c, param),
)
