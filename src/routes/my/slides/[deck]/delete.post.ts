import { routeOf } from '@/zero/shared'
import { privatePage } from '../../../../site/private-page-routes'
import { csrf } from 'hono/csrf'
import { defineHandler } from '@/zero/server'
import { requireOwner } from '../../../../auth/owner-middleware'
import { markDeckDeleted } from '../../../../decks/deletion-store'
import { deletionMismatchBody } from '../../../../decks/deck-page'
import { externalUrlOf } from '../../../../decks/own-decks'
import {
  confirmsDeletion,
  deletionConfirmationOf,
} from '../../../../decks/deletion-confirmation'
import { listOwnDecks } from '../../../../decks/own-decks-store'
import { deckTitles, notFoundBody } from '../../../../decks/pages'
import { resolveDeck } from '../../../../decks/store'
import { langOf } from '../../../../site/lang'
import { deckPathSchema, now } from '../../../../decks/shared-routes'

export default defineHandler({ param: deckPathSchema })(
  csrf(),
  requireOwner,
  async (c, { param }) => {
    const lang = langOf(c)
    const t = deckTitles(lang)
    const ownerUserId = c.get('owner').userId
    const deck = await resolveDeck(c.env.DB, ownerUserId, param.deck)
    // Unknown and foreign decks look the same.
    if (!deck) return privatePage(c, t.notFoundTitle, notFoundBody(lang), 404)
    const [form, [summary]] = await Promise.all([
      c.req.parseBody(),
      listOwnDecks(c.env.DB, ownerUserId, deck.slug),
    ])
    const confirmation = deletionConfirmationOf(
      deck.slug,
      externalUrlOf(summary),
    )
    if (!confirmsDeletion(confirmation, String(form.confirm ?? '')))
      return privatePage(
        c,
        t.deleteFailedTitle,
        deletionMismatchBody(deck.slug, lang),
        400,
      )
    const result = await markDeckDeleted(c.env.DB, {
      deckId: deck.id,
      ownerUserId,
      now: now(),
    })
    // Unknown and foreign decks look the same.
    if (result === 'not_found')
      return privatePage(c, t.notFoundTitle, notFoundBody(lang), 404)
    return c.redirect(routeOf('GET /my/slides'), 303)
  },
)
