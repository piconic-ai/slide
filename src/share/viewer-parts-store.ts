import type { EventCommunityView } from '../communities/community'
import { listHostCommunities } from '../communities/event-communities-store'
import { linkHostOf } from '../links/gather'
import { withCommunities } from '../links/link-community'
import { listShownLinks } from '../links/link-page-store'
import { listLinks, type StoredLink } from '../links/store'
import { readProfile } from '../profile/store'
import type { DeckEvent } from '../events/deck-event'
import { listDeckEvents } from '../events/store'

/**
 * A related link as the viewer shows it: with the path of the page of links
 * its slide is listed on. Only links with a pagePath can carry a community (F45-AC47).
 */
export type ViewerLink = StoredLink &
  (
    | Readonly<{ pagePath?: undefined; community?: never }>
    | Readonly<{ pagePath: string; community?: EventCommunityView }>
  )

export async function listViewerLinks(
  database: D1Database,
  deckId: string,
): Promise<readonly ViewerLink[]> {
  const stored = await listLinks(database, deckId)
  if (stored.length === 0) return []
  const shown = await listShownLinks(database, deckId)
  const paths = new Map(shown.map((link) => [link.linkId, link.path]))
  return stored.map((link) => {
    const pagePath = paths.get(link.id)
    return pagePath ? { ...link, pagePath } : link
  })
}

export async function listLinksWithCommunities(
  database: D1Database,
  links: readonly ViewerLink[],
  events: readonly DeckEvent[],
): Promise<readonly ViewerLink[]> {
  const eventCommunities = new Map<number, EventCommunityView>()
  for (const event of events) {
    if (event.community) eventCommunities.set(event.id, event.community)
  }
  const hosts = new Set(
    links.flatMap((link) =>
      link.pagePath && link.kind !== 'event' ? [linkHostOf(link.href)] : [],
    ),
  )
  const hostCommunities = hosts.size
    ? await listHostCommunities(database, [...hosts])
    : new Map<string, EventCommunityView>()
  return withCommunities(links, eventCommunities, hostCommunities)
}

export async function readViewerParts(
  database: D1Database,
  deck: Readonly<{ deckId: string; ownerUserId: string }>,
) {
  const [author, links, events] = await Promise.all([
    readProfile(database, deck.ownerUserId),
    listViewerLinks(database, deck.deckId),
    listDeckEvents(database, deck.deckId),
  ])
  return {
    author,
    links: await listLinksWithCommunities(database, links, events),
    events,
  }
}
