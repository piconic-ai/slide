import { defineHandler } from '@/zero/server'
import { HTTPException } from 'hono/http-exception'
import { z } from 'zod'
import { requireOwner } from '../../../../auth/owner-middleware'
import { recordPublished } from '../../../../metrics/published-routes'
import { resolveDeck } from '../../../../decks/store'
import { applyAuthorCommand } from '../../../../publication/author'
import {
  deckPathSchema,
  deckPublicationSchema,
  revisionSchema,
  ownOrigin,
  authorRequestSchema,
  commandOf,
  AuthorRequest,
  now,
  respond,
  messageOf,
  statusOf,
} from '../../../../publication/shared-routes'

export default defineHandler({
  param: deckPathSchema,
  response: z.strictObject({
    result: z.enum(['applied', 'unchanged']),
    publication: deckPublicationSchema,
  }),
})(ownOrigin, requireOwner, async (c, { param }) => {
  const ownerUserId = c.get('owner').userId
  const deck = await resolveDeck(c.env.DB, ownerUserId, param.deck)
  if (!deck)
    throw new HTTPException(404, {
      res: c.json({ error: 'Deck not found' }, 404),
    })
  const body = authorRequestSchema.safeParse(
    await c.req.json().catch(() => null),
  )
  if (!body.success)
    throw new HTTPException(400, {
      res: c.json({ error: 'Invalid publication request' }, 400),
    })
  const result = await applyAuthorCommand(c.env.DB, {
    deckId: deck.id,
    ownerUserId,
    command: commandOf(body.data),
    expectedRevision: body.data.expectedRevision,
    now: now(),
  })
  if (result.kind === 'not_found')
    throw new HTTPException(404, {
      res: c.json({ error: 'Deck not found' }, 404),
    })
  if (result.kind === 'applied' && body.data.action === 'publish')
    await recordPublished(c, {
      deckId: deck.id,
      deploymentId: body.data.deploymentId,
      at: now(),
    })
  const [payload, status] = respond(result)
  if (payload.error !== undefined)
    throw new HTTPException(status, { res: c.json(payload, status) })
  return payload
})
