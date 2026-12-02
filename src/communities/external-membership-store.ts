import { and, isNull, sql, type SQL, type AnyColumn } from 'drizzle-orm'
import {
  decks,
  deployments,
  communityLinks,
  communityFeedEvents,
  relatedLinks,
  relatedLinkEvents,
  events,
  externalTalks,
  lumaEventAliases,
} from '../db/schema'
import { notMutedBy } from '../mutes/store'
import { notBlockedBy } from '../blocks/store'
import { notHidden } from '../publication/takedown-store'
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
  ...meetingKeys: [SQL<string>, ...SQL<string>[]]
) => {
  const keys = sql.join(meetingKeys, sql`, `)
  return sql`(EXISTS (SELECT 1 FROM ${communityLinks}
    LEFT JOIN ${communityFeedEvents} ON ${communityFeedEvents.link_id} = ${communityLinks.id}
    WHERE ${communityLinks.community_id} = ${communityId}
      AND (${communityLinks.host} = ${host} OR ${communityFeedEvents.event_key} IN (${keys})))
    OR EXISTS (SELECT 1 FROM ${events} WHERE ${events.key} IN (${keys}) AND ${inCommunity(communityId)})
    OR EXISTS (SELECT 1 FROM ${relatedLinks} JOIN ${communityLinks}
      ON ${relatedLinks.link_host} = ${communityLinks.host}
      WHERE ${communityLinks.community_id} = ${communityId} AND ${relatedLinks.gather_key} IN (${keys})
        AND NOT EXISTS (SELECT 1 FROM ${relatedLinkEvents} WHERE ${relatedLinkEvents.link_id} = ${relatedLinks.id})
        AND ${onPublicDeck(relatedLinks.id)}))`
}

// Stored root gathering keys omit the final slash; root event keys include it.
const otherRootKey = (key: SQL<string>) => sql<string>`CASE
  WHEN instr(${key}, '?') > 0 OR instr(${key}, '#') > 0 THEN NULL
  WHEN instr(substr(${key}, 9), '/') = 0 THEN ${key} || '/'
  WHEN ${key} LIKE 'https://%/' AND instr(substr(${key}, 9, length(${key}) - 9), '/') = 0 THEN rtrim(${key}, '/')
END`

/** The public row must be visible and its originating community must still hold the meeting. */
export const visibleStoredTalk = (
  key: SQL<string>,
  viewer: string | null = null,
) =>
  and(
    isNull(externalTalks.hidden_at),
    sql`(${externalTalks.linked_deck_id} IS NULL OR EXISTS (
      SELECT 1 FROM ${decks} JOIN ${deployments}
        ON ${deployments.id} = ${decks.public_deployment_id}
        AND ${deployments.deck_id} = ${decks.id} AND ${deployments.state} = 'ready'
      WHERE ${decks.id} = ${externalTalks.linked_deck_id}
        AND ${and(notHidden, notMutedBy(viewer), notBlockedBy(viewer))}
    ))`,
    meetingInCommunity(
      externalTalks.community_id,
      meetingHost,
      key,
      otherRootKey(key),
    ),
  )

// The community tab groups a stored row under its Luma name or its original gathering key.
export const communityTalkKey = sql<string>`coalesce(${lumaEventAliases.event_key}, ${externalTalks.gather_key})`
