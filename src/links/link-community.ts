import type { EventCommunityView } from '../communities/community'
import type { ViewerLink } from '../share/viewer-parts-store'
import { linkHostOf } from './gather'
import type { StoredLink } from './store'

export function communityOfLink(
  link: StoredLink,
  eventCommunities: ReadonlyMap<number, EventCommunityView>,
  hostCommunities: ReadonlyMap<string, EventCommunityView>,
): EventCommunityView | null {
  return link.kind === 'event'
    ? (eventCommunities.get(link.eventId) ?? null)
    : (hostCommunities.get(linkHostOf(link.href)) ?? null)
}

export function withCommunities(
  links: readonly ViewerLink[],
  eventCommunities: ReadonlyMap<number, EventCommunityView>,
  hostCommunities: ReadonlyMap<string, EventCommunityView>,
): readonly ViewerLink[] {
  return links.map((link) => {
    if (!link.pagePath) return link
    const community = communityOfLink(link, eventCommunities, hostCommunities)
    return community ? { ...link, community } : link
  })
}
