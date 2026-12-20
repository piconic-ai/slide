import { routeOf } from '@/zero/shared'
import { privatePage } from '../../../../../site/private-page-routes'
import { csrf } from 'hono/csrf'
import { defineHandler } from '@/zero/server'
import { requireOwner } from '../../../../../auth/owner-middleware'
import { deckTitles, notFoundBody } from '../../../../../decks/pages'
import { resolveDeck } from '../../../../../decks/store'
import { recordFrom } from '../../../../../metrics/record-routes'
import { langOf } from '../../../../../site/lang'
import { parseLinkInput } from '../../../../../links/link'
import { addLink } from '../../../../../links/store'
import { notifyCommunityPublishedQuietly } from '../../../../../notifications/store'
import {
  readCalendarsForEventSoon,
  waitUntilOf,
} from '../../../../../feeds/reader-routes'
import { deckPathSchema, now } from '../../../../../decks/shared-routes'

/**
 * Adds a related link to the author's slide. Every outcome goes back to the
 * slide's page; a refusal carries its reason in the address.
 */
export default defineHandler({ param: deckPathSchema })(
  csrf(),
  requireOwner,
  async (c, { param }) => {
    const lang = langOf(c)
    const ownerUserId = c.get('owner').userId
    const deck = await resolveDeck(c.env.DB, ownerUserId, param.deck)
    // Unknown and foreign decks look the same.
    if (!deck || deck.deleted)
      return privatePage(
        c,
        deckTitles(lang).notFoundTitle,
        notFoundBody(lang),
        404,
      )
    const back = (reason?: string) =>
      c.redirect(
        routeOf('GET /my/slides/:deck', {
          params: { deck: deck.slug },
          query: reason ? { links: reason } : {},
        }) + '#links',
        303,
      )
    const form = await c.req.parseBody()
    const parsed = parseLinkInput({
      kind: form.kind,
      url: form.url,
      title: form.title,
    })
    if (!parsed.ok) return back(parsed.reason)
    const linkId = crypto.randomUUID()
    const result = await addLink(c.env.DB, {
      deckId: deck.id,
      ownerUserId,
      link: parsed.link,
      now: now(),
      linkId,
    })
    if (result === 'added') {
      recordFrom(c, { name: 'related_link_added', deckId: deck.id })
      // A slide that is public may now be in a community, whatever the kind
      // of the link (F20-AC21).
      await notifyCommunityPublishedQuietly(c.env.DB, {
        deckId: deck.id,
        now: now(),
        linkId,
      })
    }
    if (result === 'added' && parsed.link.kind === 'event')
      await readCalendarsForEventSoon(c.env, waitUntilOf(c), parsed.link.event)
    if (result === 'missing')
      return privatePage(
        c,
        deckTitles(lang).notFoundTitle,
        notFoundBody(lang),
        404,
      )
    return back(result === 'added' ? undefined : result)
  },
)
