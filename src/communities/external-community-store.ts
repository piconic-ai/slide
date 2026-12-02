import { sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { z } from 'zod'
import { externalTalks } from '../db/schema'
import { mayManageExternalTalks } from './role-store'
import {
  communityTalkKey,
  visibleStoredTalk,
} from './external-membership-store'
import { readableMeetingTalk, externalHttpUrl } from './external-talk-input'

const externalRow = z.object({
  key: z.string(),
  id: z.number().int().positive(),
  managedCommunityId: z.number().nullable(),
  playerUrl: z.string().nullable(),
  linkedDeckId: z.string().nullable(),
  meetingUrl: z.string(),
  url: z.string(),
  title: z.string(),
  presenter: z.string(),
  presenterPostUrl: z.string().transform(externalHttpUrl).nullable(),
  createdAt: z.number(),
})

/** Only look up talks for the community's hosted, curated or calendar meetings. */
export async function communityExternalTalks(
  database: D1Database,
  communityId: number,
  hostedKeys: readonly string[],
  viewer: string | null,
) {
  const rows = await drizzle(database).all(sql`
    WITH local_keys(key) AS (
      SELECT value FROM json_each(${JSON.stringify(hostedKeys)})
      UNION SELECT ${communityTalkKey} FROM external_talks
        LEFT JOIN luma_event_aliases ON luma_event_aliases.alias_key = external_talks.gather_key
        WHERE external_talks.community_id = ${communityId}
          AND ${visibleStoredTalk(communityTalkKey)}
      UNION SELECT f.event_key FROM community_links c JOIN community_feed_events f ON f.link_id = c.id
        WHERE c.community_id = ${communityId}
    ), stored_keys(key) AS (
      SELECT key FROM local_keys
      UNION SELECT a.alias_key FROM luma_event_aliases a JOIN local_keys l ON l.key = a.event_key
      UNION SELECT rtrim(key, '/') FROM local_keys WHERE key LIKE 'https://%/' AND instr(substr(key, 9, length(key) - 9), '/') = 0
      UNION SELECT key || '/' FROM local_keys WHERE instr(substr(key, 9), '/') = 0
    )
    SELECT ${communityTalkKey} AS key, external_talks.id, CASE WHEN ${mayManageExternalTalks(externalTalks.community_id, viewer)} THEN external_talks.community_id END AS managedCommunityId, external_talks.player_url AS playerUrl,
      external_talks.linked_deck_id AS linkedDeckId, external_talks.meeting_url AS meetingUrl, external_talks.url,
      external_talks.title, external_talks.presenter, external_talks.presenter_post_url AS presenterPostUrl, external_talks.created_at AS createdAt
    FROM external_talks
    LEFT JOIN luma_event_aliases ON luma_event_aliases.alias_key = external_talks.gather_key
    WHERE external_talks.gather_key IN (SELECT key FROM stored_keys)
      AND ${visibleStoredTalk(communityTalkKey)}
    ORDER BY external_talks.created_at, external_talks.id`)
  return externalRow.array().parse(rows).filter(readableMeetingTalk)
}
