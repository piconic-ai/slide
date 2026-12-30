import { asc, eq, min, sql, type SQL } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { events, relatedLinkEvents, relatedLinks } from '../db/schema'
import { communityHref } from '../communities/community'
import { listEventCommunities } from '../communities/event-communities-store'
import { firstPublicTitle } from '../links/link-page-store'
import { z } from 'zod'
import type { DeckEvent } from './deck-event'
import { firstEventId } from './first-event-store'

/**
 * The events a deck is a talk of, once each, in the order their first link
 * was added, each with the community it is shown with, if any.
 */
export async function listDeckEvents(
  database: D1Database,
  deckId: string,
): Promise<readonly DeckEvent[]> {
  const rows = await drizzle(database)
    .select({
      id: events.id,
      service: events.service,
      ref: events.ref,
      host: events.host,
      url: events.url,
      name: events.name,
      firstTitle: firstPublicTitle,
      first: min(relatedLinks.position),
    })
    .from(relatedLinks)
    .innerJoin(
      relatedLinkEvents,
      eq(relatedLinkEvents.link_id, relatedLinks.id),
    )
    .innerJoin(events, eq(events.id, relatedLinkEvents.event_id))
    .where(eq(relatedLinks.deck_id, deckId))
    .groupBy(events.id)
    .orderBy(asc(min(relatedLinks.position)))
    .all()
  const shown = await listEventCommunities(
    database,
    rows.map((row) => row.id),
  )
  return rows.map(({ first: _, ...event }) => {
    const community = shown.get(event.id)
    return {
      ...event,
      community: community
        ? { ...community, href: communityHref(community.handle) }
        : null,
    }
  })
}

/** A gathering, by a name that somebody gave it. */
export type Place = Readonly<{ url: string; name: string }>
/** One that a deck was presented at. Its name is empty where no event of it has one. */
export type PresentedAt = Place &
  Readonly<{
    /** Whether it is the first of all, which the page of the slides names. */
    isFirst: boolean
  }>

const presentedAtRow = z.object({
  deckId: z.string(),
  url: z.string(),
  name: z.string(),
  isFirst: z.number().transform((value) => value === 1),
})

/**
 * Where some decks were presented: the first event among the related links of each
 * that has a name, or a title that a public slide gave it, or else the first of all.
 * A deck with none is left out, and one that nobody else may see is not, which no list
 * shows anyway.
 */
async function presentedAtOf(
  database: D1Database,
  /** A query of the IDs of the decks. */
  ids: SQL,
): Promise<ReadonlyMap<string, PresentedAt>> {
  const rows = await drizzle(database).all(sql`
    SELECT deckId, url, coalesce(name, '') AS name, isFirst FROM (
      SELECT l.position, l.deck_id AS deckId, events.url,
        coalesce(events.name, ${firstPublicTitle}) AS name,
        l.position = min(l.position) OVER (PARTITION BY l.deck_id) AS isFirst
      FROM related_links AS l
      JOIN related_link_events AS e ON e.link_id = l.id
      JOIN events ON events.id = e.event_id
      WHERE l.deck_id IN (${ids}))
    ORDER BY name IS NOT NULL, position DESC`)
  // The first link with a name comes last, and stays.
  return new Map(
    presentedAtRow
      .array()
      .parse(rows)
      .map(({ deckId, ...at }) => [deckId, at]),
  )
}

/**
 * For a row of `decks` in a short list: the name of the event that the page of the
 * slides names; null also for one that nobody gave a name, which is called by its site.
 */
export const firstEventName = sql<string | null>`(
  SELECT coalesce(events.name, ${firstPublicTitle}) FROM events
  WHERE events.id = ${firstEventId})`

/** The same of the decks of an author (F21-AC71). */
export const listPresentedAt = (database: D1Database, authorUserId: string) =>
  presentedAtOf(
    database,
    sql`SELECT id FROM decks WHERE owner_user_id = ${authorUserId}`,
  )

/** And of their own and those that they stuck notes on (F54-AC4). */
export const listActedPresentedAt = (database: D1Database, userId: string) =>
  presentedAtOf(
    database,
    sql`SELECT id FROM decks WHERE owner_user_id = ${userId}
      UNION
      SELECT deck_id FROM sticky_notes
      WHERE user_id = ${userId} AND deck_id IS NOT NULL
      UNION
      SELECT x.deck_id FROM sticky_notes AS n
      JOIN external_slides AS x ON x.normalized_url = n.external_url
      WHERE n.user_id = ${userId}`,
  )
