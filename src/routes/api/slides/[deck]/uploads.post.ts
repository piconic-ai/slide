import { defineHandler } from '@/zero/server'
import { z } from 'zod'
import {
  startedSchema,
  ownOrigin,
  requireAuthor,
  jsonOnly,
  ownDeck,
  uploadLimits,
  requestStart,
  startUpload,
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
