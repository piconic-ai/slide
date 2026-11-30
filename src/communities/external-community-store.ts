import { sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { z } from 'zod'
import {
  firstGatheredTitleFor,
  firstPublicTitle,
  shownEventKey,
} from '../links/link-page-store'
import { matchesStoredMeeting } from './external-membership-store'
import { readableMeetingTalk } from './external-talk-input'

const externalRow = z.object({
  key: z.string(),
  meetingUrl: z.string(),
  url: z.string(),
  title: z.string(),
  presenter: z.string(),
  createdAt: z.number(),
  name: z.string().nullable(),
  eventUrl: z.string().nullable(),
  publicEvent: z.number(),
  eventTitle: z.string().nullable(),
  gatheredTitle: z.string().nullable(),
})

/** Only look up talks for the community's hosted, curated or calendar meetings. */
export async function communityExternalTalks(
  database: D1Database,
  communityId: number,
  hostedKeys: readonly string[],
) {
  const named = sql<string>`coalesce(a.event_key, external_talks.gather_key)`
  const rows = await drizzle(database).all(sql`
    WITH local_keys(key) AS (
      SELECT value FROM json_each(${JSON.stringify(hostedKeys)})
      UNION SELECT ${named} FROM external_talks
        LEFT JOIN luma_event_aliases a ON a.alias_key = external_talks.gather_key
        WHERE external_talks.community_id = ${communityId}
          AND ${matchesStoredMeeting(named)}
      UNION SELECT f.event_key FROM community_links c JOIN community_feed_events f ON f.link_id = c.id
        WHERE c.community_id = ${communityId}
    ), stored_keys(key) AS (
      SELECT key FROM local_keys
      UNION SELECT a.alias_key FROM luma_event_aliases a JOIN local_keys l ON l.key = a.event_key
      UNION SELECT rtrim(key, '/') FROM local_keys WHERE key LIKE 'https://%/' AND instr(substr(key, 9, length(key) - 9), '/') = 0
      UNION SELECT key || '/' FROM local_keys WHERE instr(substr(key, 9), '/') = 0
    )
    SELECT ${named} AS key, external_talks.meeting_url AS meetingUrl, external_talks.url,
      external_talks.title, external_talks.presenter, external_talks.created_at AS createdAt,
      events.name, events.url AS eventUrl, ${firstPublicTitle} AS eventTitle,
      CASE WHEN events.id IS NULL THEN 0 ELSE EXISTS(${shownEventKey(database, named).getSQL()}) END AS publicEvent,
      ${firstGatheredTitleFor(named)} AS gatheredTitle
    FROM external_talks
    LEFT JOIN luma_event_aliases a ON a.alias_key = external_talks.gather_key
    LEFT JOIN events ON events.key = ${named}
    WHERE external_talks.gather_key IN (SELECT key FROM stored_keys)
      AND ${matchesStoredMeeting(named)}
    ORDER BY external_talks.created_at, external_talks.id`)
  return externalRow.array().parse(rows).filter(readableMeetingTalk)
}
