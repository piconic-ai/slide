import { defineHandler } from '@/zero/server'
import {
  startedSchema,
  ownOrigin,
  requireAuthor,
  jsonOnly,
  uploadLimits,
  requestStart,
  startUpload,
} from '../../../uploads/api-shared-routes'

export { handleUploadError as onError } from '../../../uploads/api-shared-routes'

export default defineHandler({ response: startedSchema })(
  ownOrigin,
  requireAuthor,
  jsonOnly,
  async (c) => {
    // Read before the body, so a misconfiguration is not blamed on it.
    uploadLimits(c)
    const { attempt, name, inventory } = await requestStart(c.req.raw)
    const started = await startUpload(c, {
      ownerUserId: c.get('owner').userId,
      source: 'browser',
      target: { kind: 'new', name },
      attempt,
      inventory,
    })
    c.status(201)
    return started
  },
)
