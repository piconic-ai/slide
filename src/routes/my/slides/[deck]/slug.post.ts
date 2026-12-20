import { routeOf } from '@/zero/shared'
import { privatePage } from '../../../../site/private-page-routes'
import { csrf } from 'hono/csrf'
import { defineHandler } from '@/zero/server'
import { requireOwner } from '../../../../auth/owner-middleware'
import { deckTitles, notFoundBody } from '../../../../decks/pages'
import { chosenSlug, type SlugNotice } from '../../../../decks/slug-name'
import { renameDeck } from '../../../../decks/rename-store'
import { readHostedDeckOwner, resolveDeck } from '../../../../decks/store'
import { langOf } from '../../../../site/lang'
import { deckPathSchema } from '../../../../decks/shared-routes'

/**
 * Changes the URL name of a slide nobody was given the URL of yet. Every
 * outcome goes back to the slide's page, which says what came of it.
 */
export default defineHandler({ param: deckPathSchema })(
  csrf(),
  requireOwner,
  async (c, { param }) => {
    const lang = langOf(c)
    const ownerUserId = c.get('owner').userId
    const deck = await resolveDeck(c.env.DB, ownerUserId, param.deck)
    // This form changes only the share address of a hosted slide.
    if (
      !deck ||
      deck.deleted ||
      !(await readHostedDeckOwner(c.env.DB, deck.id))
    )
      return privatePage(
        c,
        deckTitles(lang).notFoundTitle,
        notFoundBody(lang),
        404,
      )
    const back = (slug: string, notice: SlugNotice) =>
      c.redirect(
        routeOf('GET /my/slides/:deck', {
          params: { deck: slug },
          query: { slug: notice },
        }),
        303,
      )
    const form = await c.req.parseBody()
    const chosen = chosenSlug(typeof form.slug === 'string' ? form.slug : '')
    if (!chosen.ok) return back(deck.slug, chosen.reason)
    if (chosen.slug === deck.slug) return back(deck.slug, 'renamed')
    const result = await renameDeck(c.env.DB, {
      ownerUserId,
      deckId: deck.id,
      slug: chosen.slug,
    })
    if (result === 'missing')
      return privatePage(
        c,
        deckTitles(lang).notFoundTitle,
        notFoundBody(lang),
        404,
      )
    return result === 'renamed'
      ? back(chosen.slug, 'renamed')
      : back(deck.slug, result)
  },
)
