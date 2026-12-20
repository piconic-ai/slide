import { defineHandler } from '@/zero/server'
import { HTTPException } from 'hono/http-exception'
import { z } from 'zod'
import { requireOwner } from '../../../../auth/owner-middleware'
import { resolveDeck } from '../../../../decks/store'
import { issueLaunch } from '../../../../preview/store'
import {
  deckPathSchema,
  ownOrigin,
  previewLaunchSchema,
  now,
} from '../../../../publication/shared-routes'

export default defineHandler({
  param: deckPathSchema,
  response: z.strictObject({ token: z.string().min(1) }),
})(ownOrigin, requireOwner, async (c, { param }) => {
  const ownerUserId = c.get('owner').userId
  const deck = await resolveDeck(c.env.DB, ownerUserId, param.deck)
  if (!deck)
    throw new HTTPException(404, {
      res: c.json({ error: 'Deck not found' }, 404),
    })
  const body = previewLaunchSchema.safeParse(
    await c.req.json().catch(() => null),
  )
  if (!body.success)
    throw new HTTPException(400, {
      res: c.json({ error: 'Invalid preview launch request' }, 400),
    })
  const token = await issueLaunch(c.env.DB, {
    deckId: deck.id,
    deploymentId: body.data.deploymentId,
    ownerUserId,
    now: now(),
  })
  if (token === null)
    throw new HTTPException(404, {
      res: c.json({ error: 'Version not found' }, 404),
    })
  return { token }
})
