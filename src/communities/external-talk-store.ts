import { and, eq, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { communityAdmins, externalTalks } from '../db/schema'
import { linkTargetOf } from '../links/link-address'
import { linkHostOf } from '../links/gather'
import { normalizedUrlOf } from '../links/normalize'
import {
  httpUrl,
  parseExternalTalk,
  type ExternalTalkFields,
} from './external-talk-input'
import {
  externalMeeting,
  meetingInCommunity,
  meetingHost,
} from './external-meeting-store'

type AddResult =
  | { kind: 'forbidden' }
  | { kind: keyof ExternalTalkFields }
  | { kind: 'added'; id: number }
  | { kind: 'duplicate' }
  | { kind: 'full' }

export async function addExternalTalk(
  database: D1Database,
  fields: ExternalTalkFields &
    Readonly<{
      communityId: number
      fromGathered?: string
      playerUrl: string | null
      addedBy: string
      now: number
    }>,
): Promise<AddResult> {
  const parsed = parseExternalTalk(fields)
  if (!parsed.ok) return { kind: parsed.reason }
  const input = { ...fields, ...parsed.value }
  const db = drizzle(database)
  const normalized = normalizedUrlOf(input.url)
  // A form opened on a gathered page keeps the group's written URL even when
  // a separate event now exists at that spelling. Editing the URL starts over.
  const fromGathered = fields.fromGathered === input.meetingUrl
  const { page, key, gathering } = externalMeeting(
    database,
    fromGathered ? linkTargetOf(input.meetingUrl).gatherKey : input.meetingUrl,
  )
  const admin = sql`EXISTS (SELECT 1 FROM ${communityAdmins} WHERE ${communityAdmins.community_id} = ${input.communityId} AND ${communityAdmins.user_id} = ${input.addedBy})`
  const direct = meetingInCommunity(
    input.communityId,
    linkHostOf(input.meetingUrl),
    key,
  )
  const matches = fromGathered
    ? sql`(${direct} AND EXISTS (SELECT 1 FROM ${externalTalks}
        WHERE ${gathering} AND ${externalTalks.community_id} = ${input.communityId}
        AND ${externalTalks.meeting_url} = ${input.meetingUrl}))`
    : direct
  const duplicate = sql`EXISTS (SELECT 1 FROM ${externalTalks} WHERE ${and(gathering, eq(externalTalks.normalized_url, normalized))})`
  const insert = db
    .insert(externalTalks)
    .select(
      db
        .select({
          id: sql<null>`NULL`.as('id'),
          community_id: sql<number>`${input.communityId}`.as('community_id'),
          gather_key: sql<string>`${key}`.as('gather_key'),
          meeting_url: sql<string>`${input.meetingUrl}`.as('meeting_url'),
          url: sql<string>`${input.url}`.as('url'),
          normalized_url: sql<string>`${normalized}`.as('normalized_url'),
          title: sql<string>`${input.title}`.as('title'),
          presenter: sql<string>`${input.presenter}`.as('presenter'),
          player_url: sql<string | null>`${input.playerUrl}`.as('player_url'),
          added_by: sql<string>`${input.addedBy}`.as('added_by'),
          created_at: sql<number>`${input.now}`.as('created_at'),
        })
        .from(page)
        .where(
          sql`${admin} AND ${matches} AND NOT ${duplicate} AND (SELECT count(*) FROM ${externalTalks} WHERE ${gathering}) < 100`,
        ),
    )
    .onConflictDoNothing({
      target: [externalTalks.gather_key, externalTalks.normalized_url],
    })
  const [checked, added] = await db.batch([
    db
      .select({
        reason: sql<'forbidden' | 'meetingUrl' | 'duplicate' | 'full'>`CASE
        WHEN NOT ${admin} THEN 'forbidden' WHEN NOT ${matches} THEN 'meetingUrl'
        WHEN ${duplicate} THEN 'duplicate'
        ELSE 'full' END`.as('reason'),
      })
      .from(page),
    insert.returning({ id: externalTalks.id }),
  ])
  if (added[0]) return { kind: 'added', id: added[0].id }
  return { kind: checked[0].reason }
}

export async function listMeetingTalks(
  database: D1Database,
  meetingUrl: string,
) {
  const { page, key, gathering } = externalMeeting(database, meetingUrl)
  const rows = await drizzle(database)
    .select({
      key,
      meetingUrl: externalTalks.meeting_url,
      communityId: externalTalks.community_id,
      url: externalTalks.url,
      title: externalTalks.title,
      presenter: externalTalks.presenter,
    })
    .from(page)
    .crossJoin(externalTalks)
    .where(
      and(
        gathering,
        meetingInCommunity(externalTalks.community_id, meetingHost, key),
      ),
    )
    .orderBy(externalTalks.created_at, externalTalks.id)
    .all()
  return rows.filter(
    (row) => httpUrl(row.url) !== null && httpUrl(row.meetingUrl) !== null,
  )
}

export type MeetingTalk = Awaited<ReturnType<typeof listMeetingTalks>>[number]
