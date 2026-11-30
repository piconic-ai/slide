import { desc, eq, inArray, max, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { z } from 'zod'
import { matchesStoredMeeting } from '../communities/external-membership-store'
import { readableMeetingTalk } from '../communities/external-talk-input'
import {
  externalTalkReports as reports,
  externalTalks,
  lumaEventAliases,
} from '../db/schema'
import { reportReasonSchema, type Report } from './report'

function visibleTalk(database: D1Database, id: number) {
  const key = sql<string>`coalesce(${lumaEventAliases.event_key}, ${externalTalks.gather_key})`
  return drizzle(database)
    .select({
      id: externalTalks.id,
      title: externalTalks.title,
      url: externalTalks.url,
      key: key.as('meeting_key'),
      meetingUrl: externalTalks.meeting_url,
    })
    .from(externalTalks)
    .leftJoin(
      lumaEventAliases,
      eq(lumaEventAliases.alias_key, externalTalks.gather_key),
    )
    .where(sql`${externalTalks.id} = ${id} AND ${matchesStoredMeeting(key)}`)
}

export async function readReportableTalk(database: D1Database, id: number) {
  const talk = await visibleTalk(database, id).get()
  return talk && readableMeetingTalk(talk) ? talk : null
}

export async function saveExternalReport(
  database: D1Database,
  id: number,
  userId: string,
  report: Report,
  now: number,
) {
  const db = drizzle(database)
  const talk = visibleTalk(database, id).as('talk')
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
