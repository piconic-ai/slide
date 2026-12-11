import type { EventCommunityView } from '../communities/community'
import { readViews } from '../communities/event-communities-store'
import { headingOf } from './link-heading'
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
  return community ? { community, label: headingOf(page.read.event) } : null
}
