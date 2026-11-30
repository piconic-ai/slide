import { and, isNull, sql, type SQL, type AnyColumn } from 'drizzle-orm'
import {
  communityLinks,
  communityFeedEvents,
  relatedLinks,
  relatedLinkEvents,
  events,
  externalTalks,
  lumaEventAliases,
} from '../db/schema'
import { inCommunity, onPublicDeck } from './store'

// The stored meeting URL is a serialized HTTP(S) URL without credentials.
// Community link hosts are DNS names. Keep www. and group labels, drop a port or final dot.
const afterScheme = sql`substr(${externalTalks.meeting_url}, instr(${externalTalks.meeting_url}, '//') + 2)`
const authority = sql`substr(${afterScheme}, 1, instr(${afterScheme}, '/') - 1)`
const meetingHost = sql<string>`rtrim(substr(${authority}, 1, instr(${authority} || ':', ':') - 1), '.')`

/** A matching address or calendar also admits a meeting before the first local talk. */
export const meetingInCommunity = (
  communityId: number | AnyColumn,
  host: string | SQL<string>,
  key: SQL<string>,
) =>
  sql`(EXISTS (SELECT 1 FROM ${communityLinks}
    LEFT JOIN ${communityFeedEvents} ON ${communityFeedEvents.link_id} = ${communityLinks.id}
    WHERE ${communityLinks.community_id} = ${communityId}
      AND (${communityLinks.host} = ${host} OR ${communityFeedEvents.event_key} = ${key}))
    OR EXISTS (SELECT 1 FROM ${events} WHERE ${events.key} = ${key} AND ${inCommunity(communityId)})
    OR EXISTS (SELECT 1 FROM ${relatedLinks} JOIN ${communityLinks}
      ON ${relatedLinks.link_host} = ${communityLinks.host}
      WHERE ${communityLinks.community_id} = ${communityId} AND ${relatedLinks.gather_key} = ${key}
        AND NOT EXISTS (SELECT 1 FROM ${relatedLinkEvents} WHERE ${relatedLinkEvents.link_id} = ${relatedLinks.id})
        AND ${onPublicDeck(relatedLinks.id)}))`

/** The public row must be visible and its originating community must still hold the meeting. */
export const visibleStoredTalk = (key: SQL<string>) =>
  and(
    isNull(externalTalks.hidden_at),
    meetingInCommunity(externalTalks.community_id, meetingHost, key),
  )

// The community tab groups a stored row under its Luma name or its original gathering key.
export const communityTalkKey = sql<string>`coalesce(${lumaEventAliases.event_key}, ${externalTalks.gather_key})`
