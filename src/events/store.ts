import { asc, eq, min, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { events, relatedLinkEvents, relatedLinks } from '../db/schema'
import { communityHref } from '../communities/community'
import { listEventCommunities } from '../communities/event-communities-store'
import { firstPublicTitle } from '../links/link-page-store'
import { z } from 'zod'
import type { DeckEvent } from './deck-event'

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

/** A gathering a deck was presented at, by a name that somebody gave it. */
export type PresentedAt = Readonly<{ url: string; name: string }>

const presentedAtRow = z.object({
  deckId: z.string(),
  url: z.string(),
  name: z.string(),
})

/**
 * Where each deck of an author was presented: the first event among its related
 * links that has a name, or a title that a public slide gave it. A deck with none is
 * left out, and one that nobody else may see is not, which no list shows anyway.
 */
export async function listPresentedAt(
  database: D1Database,
  authorUserId: string,
): Promise<ReadonlyMap<string, PresentedAt>> {
  const rows = await drizzle(database).all(sql`
    SELECT * FROM (
      SELECT l.deck_id AS deckId, events.url,
        coalesce(events.name, ${firstPublicTitle}) AS name
      FROM decks AS d
      JOIN related_links AS l ON l.deck_id = d.id
      JOIN related_link_events AS e ON e.link_id = l.id
      JOIN events ON events.id = e.event_id
      WHERE d.owner_user_id = ${authorUserId}
      ORDER BY l.position DESC)
    WHERE name IS NOT NULL`)
  // The first link comes last, and stays.
  return new Map(
    presentedAtRow
      .array()
      .parse(rows)
      .map(({ deckId, ...at }) => [deckId, at]),
  )
}
