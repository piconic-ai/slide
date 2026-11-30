import {
  and,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  max,
  or,
  sql,
} from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { z } from 'zod'
import { externalMeeting } from '../communities/external-meeting-store'
import {
  communityTalkKey,
  visibleStoredTalk,
} from '../communities/external-membership-store'
import { parseLinkPath } from '../links/link-address'
import { readableMeetingTalk } from '../communities/external-talk-input'
import {
  externalTalkReports as reports,
  externalTalks,
  handles,
  lumaEventAliases,
} from '../db/schema'
import { reportReasonSchema, type Report } from './report'

/** A row can remain on either public surface as the gathering's key changes. */
function reportableTalk(database: D1Database, pageUrl: string, id: number) {
  const { page, key, visible } = externalMeeting(database, pageUrl)
  const onCommunity = and(
    isNotNull(handles.handle),
    visibleStoredTalk(communityTalkKey),
  )
  return drizzle(database)
    .select({
      id: externalTalks.id,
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
    .where(and(eq(externalTalks.id, id), or(visible, onCommunity)))
}

export async function readReportableTalk(database: D1Database, id: number) {
  const stored = await drizzle(database)
    .select({ key: externalTalks.gather_key })
    .from(externalTalks)
    .where(eq(externalTalks.id, id))
    .get()
  const page = stored && parseLinkPath(stored.key)
  if (page?.kind !== 'address') return null
  const talk = await reportableTalk(database, page.url, id).get()
  return talk && readableMeetingTalk(talk)
    ? { ...talk, pageUrl: page.url }
    : null
}

export async function saveExternalReport(
  database: D1Database,
  target: Readonly<{ id: number; pageUrl: string }>,
  userId: string,
  report: Report,
  now: number,
) {
  const db = drizzle(database)
  const talk = reportableTalk(database, target.pageUrl, target.id).as('talk')
  const { reason, note } = report
  // Select the target in the write too: the row or its community link may have gone away.
  const result = await db
    .insert(reports)
    .select(
      db
        .select({
          talk_id: talk.id,
          reporter_user_id: sql<string>`${userId}`.as('reporter_user_id'),
          reason: sql<Report['reason']>`${reason}`.as('reason'),
          note: sql<string>`${note}`.as('note'),
          updated_at: sql<number>`${now}`.as('updated_at'),
        })
        .from(talk)
        .where(sql`true`),
    )
    .onConflictDoUpdate({
      target: [reports.talk_id, reports.reporter_user_id],
      set: { reason, note, updated_at: now },
    })
    .run()
  return result.meta.changes === 1
}

const listed = z.object({
  talkId: z.number().int().positive(),
  title: z.string(),
  url: z.string(),
  reason: reportReasonSchema,
  note: z.string(),
  updatedAt: z.number().int(),
})
type Listed = z.infer<typeof listed>
type ReportedExternalTalk = Pick<Listed, 'talkId' | 'title' | 'url'> & {
  reporters: number
  lastReportedAt: number
  reports: Pick<Listed, 'reason' | 'note' | 'updatedAt'>[]
}

export async function listReportedExternalTalks(
  database: D1Database,
  limit: number,
) {
  const db = drizzle(database)
  const latest = db
    .select({ id: reports.talk_id })
    .from(reports)
    .innerJoin(externalTalks, eq(externalTalks.id, reports.talk_id))
    .where(isNull(externalTalks.hidden_at))
    .groupBy(reports.talk_id)
    .orderBy(desc(max(reports.updated_at)), reports.talk_id)
    .limit(limit)
  const rows = await db
    .select({
      talkId: externalTalks.id,
      title: externalTalks.title,
      url: externalTalks.url,
      reason: reports.reason,
      note: reports.note,
      updatedAt: reports.updated_at,
    })
    .from(reports)
    .innerJoin(externalTalks, eq(externalTalks.id, reports.talk_id))
    .where(inArray(reports.talk_id, latest))
    .orderBy(desc(reports.updated_at), reports.talk_id)
  const grouped = new Map<number, ReportedExternalTalk>()
  for (const row of listed.array().parse(rows)) {
    const { talkId, title, url, ...report } = row
    const group = grouped.get(talkId)
    if (group) {
      group.reports.push(report)
      group.reporters++
    } else
      grouped.set(talkId, {
        talkId,
        title,
        url,
        reporters: 1,
        lastReportedAt: report.updatedAt,
        reports: [report],
      })
  }
  return [...grouped.values()]
}
