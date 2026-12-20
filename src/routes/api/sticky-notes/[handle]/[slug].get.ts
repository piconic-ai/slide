import { defineHandler } from '@/zero/server'
import { HTTPException } from 'hono/http-exception'
import { requireOwner } from '../../../../auth/owner-middleware'
import { listStickyNotesOfDeck } from '../../../../sticky-notes/store'
import {
  deckPathSchema,
  notesSchema,
  publicDeck,
  notFound,
} from '../../../../sticky-notes/shared-routes'

export default defineHandler({ param: deckPathSchema, response: notesSchema })(
  requireOwner,
  async (c, { param }) => {
    const deck = await publicDeck(c.env.DB, param)
    if (!deck) throw new HTTPException(404, { res: c.json(notFound, 404) })
    const notes = await listStickyNotesOfDeck(c.env.DB, {
      userId: c.get('owner').userId,
      deckId: deck.deckId,
    })
    return { notes }
  },
)
