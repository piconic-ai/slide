import { defineHandler } from '@/zero/server'
import { HTTPException } from 'hono/http-exception'
import { z } from 'zod'
import { requireOwner } from '../../../../auth/owner-middleware'
import { resolveDeck } from '../../../../decks/store'
import { readPublication } from '../../../../publication/store'
import {
  deckPathSchema,
  deckPublicationSchema,
  revisionSchema,
} from '../../../../publication/shared-routes'

export default defineHandler({
  param: deckPathSchema,
  response: z.strictObject({ publication: deckPublicationSchema }),
})(requireOwner, async (c, { param }) => {
  const ownerUserId = c.get('owner').userId
  const deck = await resolveDeck(c.env.DB, ownerUserId, param.deck)
  const publication =
    deck && (await readPublication(c.env.DB, deck.id, ownerUserId))
  if (!publication)
    throw new HTTPException(404, {
      res: c.json({ error: 'Deck not found' }, 404),
    })
  return { publication }
})
