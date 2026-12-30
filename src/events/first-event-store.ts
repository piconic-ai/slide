import { sql } from 'drizzle-orm'
import { decks } from '../db/schema'

/**
 * For a row of `decks` in a list: the ID of the event that the page of the slides
 * names, which is that of their first link to one (F24-AC57); null for none.
 */
export const firstEventId = sql<number | null>`(
  SELECT named.event_id FROM related_links AS link
  JOIN related_link_events AS named ON named.link_id = link.id
  WHERE link.deck_id = ${decks.id} ORDER BY link.position LIMIT 1)`
