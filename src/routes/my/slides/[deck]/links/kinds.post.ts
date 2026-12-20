import { routeOf } from '@/zero/shared'
import { privatePage } from '../../../../../site/private-page-routes'
import { csrf } from 'hono/csrf'
import { defineHandler } from '@/zero/server'
import { requireOwner } from '../../../../../auth/owner-middleware'
import { deckTitles, notFoundBody } from '../../../../../decks/pages'
import { resolveDeck } from '../../../../../decks/store'
import { langOf } from '../../../../../site/lang'
import { kindedOf } from '../../../../../links/link'
import { listLinks, setLinkKind } from '../../../../../links/store'
import { listLinkCommunityIds } from '../../../../../communities/store'
import { notifyCommunityPublishedQuietly } from '../../../../../notifications/store'
import {
  readCalendarsForEventSoon,
  waitUntilOf,
} from '../../../../../feeds/reader-routes'
import { kindChanges } from '../../../../../links/kind-changes'
import { deckPathSchema, now } from '../../../../../decks/shared-routes'

/**
 * Saves the kinds chosen again in the list of related links. A link whose
 * kind changed leaves its event, and joins one when it becomes an event.
 */
export default defineHandler({ param: deckPathSchema })(
  csrf(),
  requireOwner,
  async (c, { param }) => {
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
    const changes = kindChanges(
      await listLinks(c.env.DB, deck.id),
      await c.req.parseBody(),
    )
    if (!changes.ok)
      return c.redirect(
        routeOf('GET /my/slides/:deck', {
          params: { deck: deck.slug },
          query: { links: 'kind' },
        }) + '#links',
        303,
      )
    for (const change of changes.changes) {
      const kinding = kindedOf(change.kind, change.url)
      if (!kinding) continue
      // A change of kind can move the link between being matched by its event
      // and by the host it was written with (`URL.host` keeps a port, the
      // written host does not), so it may bring the slide into a community it
      // was not in, whatever the new kind.
      const before = await listLinkCommunityIds(c.env.DB, change.id)
      const changed = await setLinkKind(c.env.DB, {
        deckId: deck.id,
        ownerUserId,
        linkId: change.id,
        kinding,
        now: now(),
      })
      if (changed !== 'changed') continue
      // Only the communities the link was not in before are told.
      await notifyCommunityPublishedQuietly(c.env.DB, {
        deckId: deck.id,
        now: now(),
        linkId: change.id,
        exceptCommunities: before,
      })
      if (kinding.kind === 'event')
        await readCalendarsForEventSoon(c.env, waitUntilOf(c), kinding.event)
    }
    return c.redirect(
      routeOf('GET /my/slides/:deck', { params: { deck: deck.slug } }) +
        '#links',
      303,
    )
  },
)
