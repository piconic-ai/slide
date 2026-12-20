import { defineHandler } from '@/zero/server'
import {
  startedSchema,
  receiptSchema,
  ownOrigin,
  fail,
  UploadStatus,
  UploadErrorCode,
  UploadError,
  requireAuthor,
  jsonOnly,
  uploadLimits,
  UploadScope,
  requestStart,
  readBounded,
  startRequest,
  startFieldErrors,
  invalidInventory,
  startUpload,
  UploadStart,
  UploadTarget,
  UploadDeck,
  uploadingOwner,
  isActiveAuthor,
  failClosedDeck,
  sha256,
  now,
  resumedDeck,
  slideOfAttempt,
  rotateCredential,
  failSession,
  sessionErrors,
  startedDeck,
  guardNewAuthor,
  refuseOverCap,
  createSlide,
  SLUG_ATTEMPTS,
  pickSlug,
  rejectStart,
  failConcurrentStart,
  settleRefusedSession,
  refuseOverCapNow,
  createSession,
  readDeployment,
  receipt,
  files,
  viewUrlOf,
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
