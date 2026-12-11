import type { EventCommunityView } from '../communities/community'
import { readViews } from '../communities/event-communities-store'
import { siteNameOf } from './link-heading'
import { readLinkPage } from './link-page-resolution-store'

export type LinkCard = Readonly<{
  community: EventCommunityView
  label: string
}>

export async function readLinkCard(
  database: D1Database,
  rest: string,
): Promise<LinkCard | null> {
  const page = await readLinkPage(database, rest, async () => null)
  if (page.kind !== 'shown') return null
  const first = page.external[0]
  const community =
    page.read.community ??
    (first
      ? (await readViews(database, [first.communityId])).get(first.communityId)
      : null)
  if (!community) return null
  // The page's own heading, but the site name where the page has no title,
  // never the address (F45-AC50).
  const { event } = page.read
  return {
    community,
    label: event.name ?? event.firstTitle ?? siteNameOf(event),
  }
}
