import { privatePage } from '../../../../../site/private-page-routes'
import { currentOwner } from '../../../../../auth/owner-middleware'
import {
  accountTitles,
  deckTitles,
  notFoundBody,
  signInPrompt,
} from '../../../../../decks/pages'
import { resolveDeck } from '../../../../../decks/store'
import { langOf } from '../../../../../site/lang'
import type { EditNotice } from '../../../../../articles/edit-page'
import {
  deckPathSchema,
  showEditor,
  ArticleEnv,
  Deck,
  defineHandler,
} from '../../../../../articles/shared-routes'

const RESULTS: Readonly<Record<string, EditNotice>> = {
  updated: 'updated',
  discarded: 'discarded',
}

export default defineHandler({ param: deckPathSchema })(async (
  c,
  { param },
) => {
  const owner = await currentOwner(c)
  const lang = langOf(c)
  if (!owner)
    return privatePage(
      c,
      accountTitles(lang).signInTitle,
      signInPrompt(lang),
      401,
    )
  const deck = await resolveDeck(c.env.DB, owner.userId, param.deck)
  // Unknown, foreign and deleted decks look the same.
  if (!deck || deck.deleted)
    return privatePage(
      c,
      deckTitles(lang).notFoundTitle,
      notFoundBody(lang),
      404,
    )
  return showEditor(c, deck, owner, {
    body: null,
    notice: RESULTS[c.req.query('result') ?? ''] ?? null,
    status: 200,
  })
})
