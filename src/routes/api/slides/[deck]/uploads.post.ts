import { defineHandler } from '@/zero/server'
import { z } from 'zod'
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
  ownDeck,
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
} from '../../../../uploads/api-shared-routes'

export { handleUploadError as onError } from '../../../../uploads/api-shared-routes'

export default defineHandler({
  param: z.object({ deck: z.string() }),
  response: startedSchema,
})(ownOrigin, requireAuthor, jsonOnly, async (c, { param }) => {
  const owner = c.get('owner')
  const deck = await ownDeck(c.env, owner.userId, param.deck)
  // Read before the body, so a misconfiguration is not blamed on it.
  uploadLimits(c)
  const { attempt, inventory } = await requestStart(c.req.raw)
  const started = await startUpload(c, {
    ownerUserId: owner.userId,
    source: 'browser',
    target: { kind: 'version', deck },
    attempt,
    inventory,
  })
  c.status(201)
  return started
})
