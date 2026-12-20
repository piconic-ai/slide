import {
  parseAvailableAt,
  registrationNotice,
} from '../../../external-slides/notice'
import { claimStateOf } from '../../../reports/authorship-check'
import { readAuthorshipClaim } from '../../../reports/authorship-store'
import { privatePage } from '../../../site/private-page-routes'
import { defineHandler } from '@/zero/server'
import { currentOwner } from '../../../auth/owner-middleware'
import { deckListBody, deckListTitle } from '../../../decks/deck-list-page'
import { listOwnDecks } from '../../../decks/own-decks-store'
import {
  accountTitles,
  homePagePolicy,
  signInPrompt,
} from '../../../decks/pages'
import { langOf } from '../../../site/lang'
import { readHandle } from '../../../share/store'
import { deckIdSchema } from '../../../decks/deck-id'
import { contentBaseOf } from '../../../preview/config'

export default defineHandler(async (c) => {
  const owner = await currentOwner(c)
  const lang = langOf(c)
  if (!owner)
    return privatePage(
      c,
      accountTitles(lang).signInTitle,
      signInPrompt(lang),
      401,
    )
  const contentBase = contentBaseOf(c.env)
  const notice = registrationNotice.safeParse(c.req.query('registration'))
  const claimId = c.req.query('claim')
  const claimDeck = deckIdSchema.safeParse(claimId)
  const [decks, handle, claim] = await Promise.all([
    listOwnDecks(c.env.DB, owner.userId),
    readHandle(c.env.DB, owner.userId),
    notice.success && notice.data === 'claimed' && claimDeck.success
      ? readAuthorshipClaim(c.env.DB, claimDeck.data, owner.userId)
      : undefined,
  ])
  const state = claim && claimStateOf(claim).kind
  const issued = state === 'issued' || state === 'requested'
  return privatePage(
    c,
    deckListTitle(lang),
    deckListBody(
      decks,
      lang,
      contentBase,
      handle,
      notice.success ? notice.data : undefined,
      claimId,
      parseAvailableAt(c.req.query('available')),
      issued,
    ),
    200,
    'wide',
    homePagePolicy(contentBase).replace(
      "style-src 'unsafe-inline'",
      "style-src 'self'",
    ),
  )
})
