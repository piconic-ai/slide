import { and, isNull, sql } from 'drizzle-orm'
import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core'
import { decks, suspensions } from '../db/schema'

/** The columns of a deck, or of an alias of `decks`, the conditions read. */
export type DeckColumns = Readonly<{
  owner_user_id: AnySQLiteColumn
  hidden_at: AnySQLiteColumn
}>

/** No suspension on the deck's owner; `deck` is an alias when two decks meet. */
export const notSuspendedOf = (deck: DeckColumns) =>
  sql`NOT EXISTS (SELECT 1 FROM ${suspensions}
  WHERE ${suspensions.user_id} = ${deck.owner_user_id})`

/**
 * The condition that no operator has hidden the deck or suspended its owner.
 * Every query that shows a deck or its files to a reader carries it.
 */
export const notHiddenOf = (deck: DeckColumns) =>
  and(isNull(deck.hidden_at), notSuspendedOf(deck))

export const notHidden = notHiddenOf(decks)
