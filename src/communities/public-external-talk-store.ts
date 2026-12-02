import { and, eq, isNotNull, isNull, or, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { externalTalks, handles, lumaEventAliases } from '../db/schema'
import { parseLinkPath } from '../links/link-address'
import { externalMeeting } from './external-meeting-store'
import {
  communityTalkKey,
  visibleStoredTalk,
} from './external-membership-store'
import { externalHttpUrl, readableMeetingTalk } from './external-talk-input'

/** A row can remain on either public surface as the gathering's key changes. */
export function publicExternalTalkQuery(
  database: D1Database,
  pageUrl: string,
  id: number,
  includeLinked = false,
) {
  const { page, key, visible } = externalMeeting(database, pageUrl)
  const onCommunity = and(
    isNotNull(handles.handle),
    visibleStoredTalk(communityTalkKey),
  )
  return drizzle(database)
    .select({
      id: externalTalks.id,
      linkedDeckId: externalTalks.linked_deck_id,
      communityId: externalTalks.community_id,
      coverSource: externalTalks.cover_source_url,
      coverImage: externalTalks.cover_image_url,
      coverExpires: externalTalks.cover_expires_at,
      presenter: externalTalks.presenter,
      presenterPostUrl: externalTalks.presenter_post_url,
      title: externalTalks.title,
      url: externalTalks.url,
      meetingUrl: externalTalks.meeting_url,
      key,
      backToCommunity: sql<
        string | null
      >`CASE WHEN ${visible} THEN NULL ELSE ${handles.handle} END`,
    })
    .from(page)
    .crossJoin(externalTalks)
    .leftJoin(
      lumaEventAliases,
      eq(lumaEventAliases.alias_key, externalTalks.gather_key),
    )
    .leftJoin(
      handles,
      and(
        eq(handles.owner_kind, 'community'),
        eq(handles.owner_id, sql`CAST(${externalTalks.community_id} AS TEXT)`),
      ),
    )
    .where(
      and(
        eq(externalTalks.id, id),
        includeLinked ? undefined : isNull(externalTalks.linked_deck_id),
        or(visible, onCommunity),
      ),
    )
}

export async function readPublicExternalTalk(
  database: D1Database,
  id: number,
  includeLinked = false,
) {
  const stored = await drizzle(database)
    .select({ key: externalTalks.gather_key })
    .from(externalTalks)
    .where(eq(externalTalks.id, id))
    .get()
  const page = stored && parseLinkPath(stored.key)
  if (page?.kind !== 'address') return null
  const talk = await publicExternalTalkQuery(
    database,
    page.url,
    id,
    includeLinked,
  ).get()
  return talk &&
    (includeLinked || !talk.linkedDeckId) &&
    readableMeetingTalk(talk)
    ? {
        ...talk,
        presenterPostUrl:
          talk.presenterPostUrl && externalHttpUrl(talk.presenterPostUrl),
        pageUrl: page.url,
      }
    : null
}
