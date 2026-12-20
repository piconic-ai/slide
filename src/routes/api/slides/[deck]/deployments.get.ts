import { defineHandler } from '@/zero/server'
import { HTTPException } from 'hono/http-exception'
import { requireOwner } from '../../../../auth/owner-middleware'
import { listDeckHistory } from '../../../../decks/history-store'
import { resolveDeck } from '../../../../decks/store'
import {
  deckPathSchema,
  historyQuerySchema,
  historyPageSchema,
  now,
  nextCursor,
} from '../../../../decks/shared-routes'

export default defineHandler({
  param: deckPathSchema,
  query: historyQuerySchema,
  response: historyPageSchema,
})(requireOwner, async (c, { param, query }) => {
  const ownerUserId = c.get('owner').userId
  const deck = await resolveDeck(c.env.DB, ownerUserId, param.deck)
  const history =
    deck &&
    (await listDeckHistory(c.env.DB, {
      deckId: deck.id,
      ownerUserId,
      now: now(),
      before: query.before,
    }))
  if (!deck || !history)
    throw new HTTPException(404, {
      res: c.json({ error: 'Deck not found' }, 404),
    })
  return { deployments: history, nextCursor: nextCursor(history) }
})
