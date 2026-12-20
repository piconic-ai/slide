import { routeOf } from '@/zero/shared'
import { privatePage } from '../../../../../../site/private-page-routes'
import { csrf } from 'hono/csrf'
import { defineHandler } from '@/zero/server'
import { z } from 'zod'
import { requireOwner } from '../../../../../../auth/owner-middleware'
import { deckTitles, notFoundBody } from '../../../../../../decks/pages'
import { resolveDeck } from '../../../../../../decks/store'
import { langOf } from '../../../../../../site/lang'
import { removeLink } from '../../../../../../links/store'
import { deckPathSchema } from '../../../../../../decks/shared-routes'

export default defineHandler({
  param: deckPathSchema.extend({ link: z.string() }),
})(csrf(), requireOwner, async (c, { param }) => {
  const lang = langOf(c)
  const ownerUserId = c.get('owner').userId
  const deck = await resolveDeck(c.env.DB, ownerUserId, param.deck)
  if (!deck || deck.deleted)
    return privatePage(
      c,
      deckTitles(lang).notFoundTitle,
      notFoundBody(lang),
      404,
    )
  await removeLink(c.env.DB, {
    deckId: deck.id,
    ownerUserId,
    linkId: param.link,
  })
  return c.redirect(
    routeOf('GET /my/slides/:deck', { params: { deck: deck.slug } }) + '#links',
    303,
  )
})
