import type { EventCommunityView } from '../communities/community'
import type { ViewerLink } from '../share/viewer-parts-store'
import { githubRepoUrlOf } from './github-repo'
import { linkHostOf } from './gather'
import type { StoredLink } from './store'

type CommunityMap = ReadonlyMap<string, EventCommunityView>
type LinkCommunities = Readonly<{ byHost: CommunityMap; byRepo: CommunityMap }>

export function communityOfLink(
  link: StoredLink,
  eventCommunities: ReadonlyMap<number, EventCommunityView>,
  linkCommunities: LinkCommunities,
): EventCommunityView | null {
  if (link.kind === 'event') return eventCommunities.get(link.eventId) ?? null
  const host = linkHostOf(link.href)
  // href is sanitized_url ?? url. Removing query parameters leaves the repository
  // key derived from url unchanged because githubRepoUrlOf discards the query.
  const byRepoOf = (href: string) => {
    const repo = githubRepoUrlOf(href)
    return repo === null ? undefined : linkCommunities.byRepo.get(repo)
  }
  return linkCommunities.byHost.get(host) ?? byRepoOf(link.href) ?? null
}

export function withCommunities(
  links: readonly ViewerLink[],
  eventCommunities: ReadonlyMap<number, EventCommunityView>,
  linkCommunities: LinkCommunities,
): readonly ViewerLink[] {
  return links.map((link) => {
    if (!link.pagePath) return link
    const community = communityOfLink(link, eventCommunities, linkCommunities)
    return community ? { ...link, community } : link
  })
}
