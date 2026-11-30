import { sql, type AnyColumn } from 'drizzle-orm'
import {
  communityLinks,
  communityFeedEvents,
  relatedLinks,
  relatedLinkEvents,
  events,
} from '../db/schema'
import { linkHostOf } from '../links/gather'
import { linkTargetOf } from '../links/link-address'
import {
  findAliasedKey,
  findEventIdsByKey,
  findShownEventUrl,
} from '../links/link-page-store'
import { inCommunity, onPublicDeck } from './store'

/** Use the same event page or gathered-link page that /link/ opens. */
export async function externalMeetingKey(database: D1Database, url: string) {
  const target = linkTargetOf(url)
  if (target.eventShaped && target.eventKey)
    return (await findAliasedKey(database, target.eventKey)) ?? target.eventKey
  if (target.eventKey && target.eventKey !== target.gatherKey) {
    const [id] = await findEventIdsByKey(database, [target.eventKey])
    if (id !== undefined && (await findShownEventUrl(database, id)))
      return target.eventKey
  }
  return target.gatherKey
}

/** A matching address or calendar also admits a meeting before the first local talk. */
export const meetingInCommunity = (
  communityId: number | AnyColumn,
  url: string,
  key: string,
) =>
  sql`(EXISTS (SELECT 1 FROM ${communityLinks}
    LEFT JOIN ${communityFeedEvents} ON ${communityFeedEvents.link_id} = ${communityLinks.id}
    WHERE ${communityLinks.community_id} = ${communityId}
      AND (${communityLinks.host} = ${linkHostOf(url)} OR ${communityFeedEvents.event_key} = ${key}))
    OR EXISTS (SELECT 1 FROM ${events} WHERE ${events.key} = ${key} AND ${inCommunity(communityId)})
    OR EXISTS (SELECT 1 FROM ${relatedLinks} JOIN ${communityLinks}
      ON ${relatedLinks.link_host} = ${communityLinks.host}
      WHERE ${communityLinks.community_id} = ${communityId} AND ${relatedLinks.gather_key} = ${key}
        AND NOT EXISTS (SELECT 1 FROM ${relatedLinkEvents} WHERE ${relatedLinkEvents.link_id} = ${relatedLinks.id})
        AND ${onPublicDeck(relatedLinks.id)}))`
