import { and, desc, eq, isNull } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { externalTalks, lumaEventAliases } from '../db/schema'
import {
  communityTalkKey,
  visibleStoredTalk,
} from './external-membership-store'
import { readableMeetingTalk } from './external-talk-input'

/** All public placements of this source, including when opened from a bookmark. */
export async function externalDocumentListings(
  database: D1Database,
  key: string,
) {
  const rows = await drizzle(database)
    .select({
      id: externalTalks.id,
      title: externalTalks.title,
      presenter: externalTalks.presenter,
      url: externalTalks.url,
      playerUrl: externalTalks.player_url,
      presenterPostUrl: externalTalks.presenter_post_url,
      meetingUrl: externalTalks.meeting_url,
      key: communityTalkKey,
    })
    .from(externalTalks)
    .leftJoin(
      lumaEventAliases,
      eq(lumaEventAliases.alias_key, externalTalks.gather_key),
    )
    .where(
      and(
        eq(externalTalks.normalized_url, key),
        isNull(externalTalks.linked_deck_id),
        visibleStoredTalk(communityTalkKey),
      ),
    )
    .orderBy(desc(externalTalks.created_at), desc(externalTalks.id))
  return rows.filter(readableMeetingTalk)
}
