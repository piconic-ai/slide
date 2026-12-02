import { and, eq, inArray, isNull, ne, notExists, or, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { communityAdmins, externalTalks, lumaEventAliases } from '../db/schema'
import { linkTargetOf, parseLinkPath } from '../links/link-address'
import { linkHostOf } from '../links/gather'
import { normalizedUrlOf } from '../links/normalize'
import {
  externalHttpUrl,
  readableMeetingTalk,
  parseExternalTalk,
  type ExternalTalkFields,
  type ExternalTalkEdit,
} from './external-talk-input'
import { externalMeeting } from './external-meeting-store'
import {
  communityTalkKey,
  visibleStoredTalk,
  meetingInCommunity,
} from './external-membership-store'

type AddResult =
  | { kind: 'forbidden' }
  | { kind: keyof ExternalTalkFields }
  | { kind: 'added'; id: number }
  | { kind: 'duplicate' }
  | { kind: 'full' }

const isAdmin = (communityId: number, userId: string) =>
  sql`EXISTS (SELECT 1 FROM ${communityAdmins} WHERE ${communityAdmins.community_id} = ${communityId} AND ${communityAdmins.user_id} = ${userId})`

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
  const admin = isAdmin(input.communityId, input.addedBy)
  const direct = meetingInCommunity(
    input.communityId,
    linkHostOf(input.meetingUrl),
    key,
  )
  const matches = fromGathered
    ? sql`(${direct} AND EXISTS (SELECT 1 FROM ${externalTalks}
        WHERE ${gathering} AND ${externalTalks.community_id} = ${input.communityId}
        AND ${isNull(externalTalks.hidden_at)} AND ${externalTalks.meeting_url} = ${input.meetingUrl}))`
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
          hidden_at: sql<null>`NULL`.as('hidden_at'),
          added_by: sql<string>`${input.addedBy}`.as('added_by'),
          created_at: sql<number>`${input.now}`.as('created_at'),
          presenter_post_url: sql<
            string | null
          >`${input.presenterPostUrl ?? null}`.as('presenter_post_url'),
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

const storedPostUrl = sql`${externalTalks.presenter_post_url}`.mapWith(
  externalHttpUrl,
)

function meetingRows(database: D1Database, meetingUrl: string) {
  const { page, key, visible } = externalMeeting(database, meetingUrl)
  return drizzle(database)
    .select({
      key,
      playerUrl: externalTalks.player_url,
      id: externalTalks.id,
      meetingUrl: externalTalks.meeting_url,
      communityId: externalTalks.community_id,
      url: externalTalks.url,
      title: externalTalks.title,
      presenter: externalTalks.presenter,
      presenterPostUrl: storedPostUrl,
      createdAt: externalTalks.created_at,
    })
    .from(page)
    .crossJoin(externalTalks)
    .where(visible)
    .orderBy(externalTalks.created_at, externalTalks.id)
}

export async function listMeetingTalks(
  database: D1Database,
  meetingUrl: string,
) {
  return (await meetingRows(database, meetingUrl).all()).filter(
    readableMeetingTalk,
  )
}

/** Read the same visible rows as the gathering pages in a single D1 round trip. */
export async function listMeetingTalksByPage(
  database: D1Database,
  pages: readonly string[],
) {
  const [first, ...rest] = pages
  const result = new Map<string, MeetingTalk[]>()
  if (!first) return result
  const rows = await drizzle(database).batch([
    meetingRows(database, first),
    ...rest.map((page) => meetingRows(database, page)),
  ])
  rows.forEach((talks, i) =>
    result.set(pages[i]!, talks.filter(readableMeetingTalk)),
  )
  return result
}

function managedMeetingRows(
  database: D1Database,
  communityId: number,
  userId: string,
  meetingUrl: string,
) {
  const { page, gathering, key } = externalMeeting(database, meetingUrl)
  return drizzle(database)
    .select({
      id: externalTalks.id,
      meetingUrl: externalTalks.meeting_url,
      url: externalTalks.url,
      title: externalTalks.title,
      presenter: externalTalks.presenter,
      presenterPostUrl: storedPostUrl,
      playerUrl: externalTalks.player_url,
    })
    .from(page)
    .crossJoin(externalTalks)
    .leftJoin(
      lumaEventAliases,
      eq(lumaEventAliases.alias_key, externalTalks.gather_key),
    )
    .where(
      and(
        gathering,
        eq(externalTalks.community_id, communityId),
        isAdmin(communityId, userId),
        or(visibleStoredTalk(communityTalkKey), visibleStoredTalk(key)),
      ),
    )
    .orderBy(externalTalks.created_at, externalTalks.id)
}

export async function listManagedMeetingTalks(
  database: D1Database,
  communityId: number,
  userId: string,
  meetingUrl: string,
) {
  const rows = await managedMeetingRows(
    database,
    communityId,
    userId,
    meetingUrl,
  )
  return rows
    .filter(readableMeetingTalk)
    .map(({ meetingUrl: _meetingUrl, ...talk }) => talk)
}

export type MeetingTalk = Awaited<ReturnType<typeof listMeetingTalks>>[number]

export type ManagedTalk = Readonly<{
  communityId: number
  talkId: number
  userId: string
}>

const managedRow = ({ communityId, talkId, userId }: ManagedTalk) =>
  and(
    eq(externalTalks.id, talkId),
    isNull(externalTalks.hidden_at),
    eq(externalTalks.community_id, communityId),
    isAdmin(communityId, userId),
  )

export type MeetingTalkEdit = Partial<
  Pick<ExternalTalkEdit, 'title' | 'presenterPostUrl'>
>

type UrlCorrection =
  | ({ source: 'gathering'; url: string } & MeetingTalkEdit)
  | ({ source: 'community' } & ExternalTalkEdit)

async function correctExternalTalkUrl(
  database: D1Database,
  target: ManagedTalk & { pageUrl: string; url: string },
  edit: UrlCorrection,
  playerUrl: string | null,
) {
  const db = drizzle(database)
  const meeting = externalMeeting(database, target.pageUrl)
  const normalized = normalizedUrlOf(edit.url)
  const row = and(
    managedRow(target),
    edit.source === 'gathering' ? meeting.visible : undefined,
  )
  const storedKey = db
    .select({ key: externalTalks.gather_key })
    .from(externalTalks)
    .where(eq(externalTalks.id, target.talkId))
  const duplicate = db
    .select({ id: externalTalks.id })
    .from(externalTalks)
    .where(
      and(
        ne(externalTalks.id, target.talkId),
        eq(externalTalks.normalized_url, normalized),
        or(meeting.gathering, inArray(externalTalks.gather_key, storedKey)),
      ),
    )
  const [existing, updated] = await db.batch([
    db
      .select({ url: externalTalks.url })
      .from(meeting.page)
      .crossJoin(externalTalks)
      .where(row),
    db
      .update(externalTalks)
      .set({
        url: edit.url,
        normalized_url: normalized,
        player_url: playerUrl ?? (edit.url === target.url ? undefined : null),
        title: edit.title,
        presenter: edit.source === 'community' ? edit.presenter : undefined,
        presenter_post_url: edit.presenterPostUrl,
      })
      .from(meeting.page)
      .where(
        and(
          row,
          eq(externalTalks.url, target.url),
          edit.url === target.url ? undefined : notExists(duplicate),
        ),
      ),
  ])
  if (updated.meta.changes === 1) return 'updated'
  if (!existing[0]) return 'notFound'
  return existing[0].url === target.url ? 'duplicate' : 'stale'
}

export function updateExternalTalk(
  database: D1Database,
  target: ManagedTalk & { pageUrl: string; url: string },
  fields: ExternalTalkEdit,
  playerUrl: string | null,
) {
  return correctExternalTalkUrl(
    database,
    target,
    { ...fields, source: 'community' },
    playerUrl,
  )
}

export function updateMeetingTalkUrl(
  database: D1Database,
  target: ManagedTalk,
  pageMeetingUrl: string,
  currentUrl: string,
  url: string,
  playerUrl: string | null,
  fields: MeetingTalkEdit = {},
) {
  return correctExternalTalkUrl(
    database,
    { ...target, pageUrl: pageMeetingUrl, url: currentUrl },
    { ...fields, source: 'gathering', url },
    playerUrl,
  )
}

/** Recheck the reader page, visibility and admin rights in the metadata write. */
export async function updateMeetingTalk(
  database: D1Database,
  target: ManagedTalk,
  pageMeetingUrl: string,
  edit: MeetingTalkEdit,
) {
  const db = drizzle(database)
  const meeting = externalMeeting(database, pageMeetingUrl)
  const updated = await db
    .update(externalTalks)
    .set({ title: edit.title, presenter_post_url: edit.presenterPostUrl })
    .from(meeting.page)
    .where(and(managedRow(target), meeting.visible))
    .returning({ id: externalTalks.id })
    .get()
  return updated !== undefined
}

export async function removeExternalTalk(
  database: D1Database,
  target: ManagedTalk,
) {
  const removed = await drizzle(database)
    .delete(externalTalks)
    .where(managedRow(target))
    .returning({ id: externalTalks.id })
    .get()
  return removed !== undefined
}

/** Check current gathering membership in the delete, using the same rows as the list. */
export async function removeVisibleMeetingTalk(
  database: D1Database,
  target: ManagedTalk,
  pageMeetingUrl?: string,
) {
  const db = drizzle(database)
  if (pageMeetingUrl !== undefined) {
    const meeting = externalMeeting(database, pageMeetingUrl)
    const visibleRow = db
      .select({ id: externalTalks.id })
      .from(meeting.page)
      .crossJoin(externalTalks)
      .where(and(managedRow(target), meeting.visible))
    const removed = await db
      .delete(externalTalks)
      .where(inArray(externalTalks.id, visibleRow))
      .returning({ id: externalTalks.id })
      .get()
    return removed !== undefined
  }
  const stored = await db
    .select({
      key: externalTalks.gather_key,
      url: externalTalks.url,
      meetingUrl: externalTalks.meeting_url,
    })
    .from(externalTalks)
    .where(managedRow(target))
    .get()
  if (!stored || !readableMeetingTalk(stored)) return false
  const page = parseLinkPath(stored.key)
  if (page.kind !== 'address') return false
  const rows = managedMeetingRows(
    database,
    target.communityId,
    target.userId,
    page.url,
  ).as('rows')
  const removed = await db
    .delete(externalTalks)
    .where(
      and(
        eq(externalTalks.id, target.talkId),
        inArray(externalTalks.id, db.select({ id: rows.id }).from(rows)),
      ),
    )
    .returning({ id: externalTalks.id })
    .get()
  return removed !== undefined
}
