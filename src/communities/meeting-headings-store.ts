import { sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { z } from 'zod'
import { EVENT_SERVICES } from '../events/event-url'
import { gatheredHeading } from '../links/link-heading'
import {
  eventPagePath,
  linkPagePath,
  gatheredPageKey,
  isDistinctEventKey,
  linkTargetOf,
} from '../links/link-address'
import {
  firstGatheredTitleFor,
  firstPublicTitle,
  shownEventKey,
} from '../links/link-page-store'
import type { CommunityLink } from './community'

type MeetingHeading = Omit<
  CommunityLink,
  'talks' | 'externalTalks' | 'firstLinkHost'
>
type ResolvedMeeting = Readonly<{
  heading: MeetingHeading
  storedEvent: boolean
  gatherKey: string
  href: string
}>
type MeetingPage = Readonly<{
  page: string
  firstExternalKey: string | undefined
}>

const row = z.object({
  page: z.string(),
  gatherKey: z.string(),
  hasExternal: z.number(),
  eventId: z.number().nullable(),
  publicEvent: z.number(),
  firstTitle: z.string().nullable(),
})
const storedEvent = z.object({
  service: z.enum(EVENT_SERVICES),
  ref: z.string(),
  host: z.string(),
  url: z.string(),
  name: z.string().nullable(),
})

/** Resolve one heading per listed page, using the event and gathering keys
 * its /link/ route reads. A public event takes precedence over gathered links. */
export async function readMeetingHeadings(
  database: D1Database,
  pages: readonly MeetingPage[],
) {
  const headings = new Map<string, ResolvedMeeting>()
  if (!pages.length) return headings
  const keys = pages.map(({ page, firstExternalKey }) => {
    const target = linkTargetOf(page)
    const revive =
      firstExternalKey !== undefined &&
      isDistinctEventKey(target, firstExternalKey)
    return {
      page,
      eventKey: target.eventKey,
      gatherKey: target.gatherKey,
      hasExternal: firstExternalKey !== undefined,
      revive,
      separate: gatheredPageKey(target, revive) !== target.gatherKey,
    }
  })
  const eventKey = sql<string>`p.value ->> 'eventKey'`
  const result = await drizzle(database).all(sql`
    WITH candidates AS MATERIALIZED (
      SELECT p.value ->> 'page' AS page,
        CASE WHEN events.id IS NOT NULL AND p.value ->> 'separate'
          THEN p.value ->> 'eventKey' ELSE p.value ->> 'gatherKey' END AS gatherKey,
        p.value ->> 'revive' AS revive, p.value ->> 'hasExternal' AS hasExternal, events.id AS eventId,
        CASE WHEN events.id IS NULL THEN 0 ELSE EXISTS(${shownEventKey(database, eventKey).getSQL()}) END AS publicEvent
      FROM json_each(${JSON.stringify(keys)}) p
      LEFT JOIN events ON events.key = ${eventKey}
    )
    SELECT c.page, c.gatherKey, c.hasExternal, c.publicEvent, events.id AS eventId,
      events.service, events.ref, events.host, events.url, events.name,
      CASE WHEN c.publicEvent THEN ${firstPublicTitle} ELSE ${firstGatheredTitleFor(sql`c.gatherKey`)} END AS firstTitle
    FROM candidates c LEFT JOIN events ON events.id = c.eventId AND (c.publicEvent OR c.revive)`)
  for (const value of result) {
    const stored = row.parse(value)
    const event = stored.eventId === null ? undefined : storedEvent.parse(value)
    headings.set(stored.page, {
      heading: {
        ...gatheredHeading(
          linkTargetOf(stored.page),
          stored.gatherKey,
          stored.firstTitle,
          !!stored.hasExternal,
          event,
        ),
        eventId: stored.publicEvent ? stored.eventId : null,
      },
      storedEvent: event !== undefined,
      gatherKey: stored.gatherKey,
      href: event ? eventPagePath(event.url) : linkPagePath(stored.page),
    })
  }
  return headings
}
