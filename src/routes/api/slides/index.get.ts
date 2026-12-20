import { defineHandler } from '@/zero/server'
import { z } from 'zod'
import { requireOwner } from '../../../auth/owner-middleware'
import { listDeckSlugs } from '../../../decks/store'
import { deckSlugSchema } from '../../../decks/deck-id'

export default defineHandler({
  response: z.strictObject({
    decks: z.array(z.strictObject({ deck: deckSlugSchema })),
  }),
})(requireOwner, async (c) => {
  const slugs = await listDeckSlugs(c.env.DB, c.get('owner').userId)
  return { decks: slugs.map((deck) => ({ deck })) }
})
