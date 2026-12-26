import { csrf } from 'hono/csrf'
import { HTTPException } from 'hono/http-exception'
import { z } from 'zod'
import { routeOf } from '@/zero/shared'
import { defineHandler } from '@/zero/server'
import { requireOwner } from '../../../../auth/owner-middleware'
import { chooseColours } from '../../../../decks/colours-store'
import { deckPathSchema } from '../../../../decks/shared-routes'
import { SLIDE_COLOURS } from '../../../../decks/slide-colours'
import { resolveDeck } from '../../../../decks/store'
import { acceptsJson } from '../../../../site/form-response-routes'

const choiceSchema = z.object({ colours: z.enum(SLIDE_COLOURS) })

/**
 * Keeps the colours the author chose for a slide (F52-AC2). A script is told
 * which the slide has now; a form without one goes back to the slide's page.
 */
export default defineHandler({
  param: deckPathSchema,
  response: choiceSchema.strict(),
})(csrf(), requireOwner, async (c, { param }) => {
  c.header('Cache-Control', 'private, no-store')
  const owner = c.get('owner').userId
  const deck = await resolveDeck(c.env.DB, owner, param.deck)
  if (!deck || deck.deleted) return c.notFound()
  const choice = choiceSchema.safeParse(await c.req.parseBody({ all: true }))
  if (choice.success)
    await chooseColours(c.env.DB, { deckId: deck.id, owner, ...choice.data })
  if (!acceptsJson(c))
    return c.redirect(
      routeOf('GET /my/slides/:deck', { params: { deck: deck.slug } }) +
        '#colours',
      303,
    )
  if (choice.success) return choice.data
  throw new HTTPException(400, {
    res: c.json({ error: 'unknown_colours' }, 400),
  })
})
