import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { stickyNotes } from '../db/schema'
import {
  toStickyNoteView,
  type CreateStickyNote,
  type UpdateStickyNote,
} from './note'

type OwnedNote = { userId: string; id: string }
type DeckSnapshot = {
  deckId: string
  slug: string
  title: string
  authorHandle: string
}

/**
 * Adds a note, or changes the one this reader has there already. It names none of
 * the indexes that keep one note a page: this code also runs on a database without
 * them, so that a later release can drop them (F48-AC101).
 */
async function saveNote(
  database: D1Database,
  values: typeof stickyNotes.$inferInsert,
) {
  const db = drizzle(database)
  const add = () =>
    db
      .insert(stickyNotes)
      .values(values)
      .onConflictDoNothing()
      .returning()
      .get()
  /** The first of them alone, should the page have several by now. */
  const there = () =>
    db
      .select({ id: stickyNotes.id })
      .from(stickyNotes)
      .where(
        and(
          eq(stickyNotes.user_id, values.user_id),
          eq(stickyNotes.target_kind, values.target_kind),
          sql`${stickyNotes.deck_id} IS ${values.deck_id ?? null}`,
          sql`${stickyNotes.external_url} IS ${values.external_url ?? null}`,
          sql`${stickyNotes.page} IS ${values.page ?? null}`,
        ),
      )
      .orderBy(asc(stickyNotes.created_at), asc(stickyNotes.id))
      .limit(1)
  const change = () =>
    db
      .update(stickyNotes)
      // The title and author are refreshed like a new note's snapshot.
      .set({
        note: values.note,
        color: values.color,
        slide_title: values.slide_title,
        author_handle: values.author_handle,
        slide_slug: values.slide_slug,
        updated_at: values.updated_at,
      })
      .where(inArray(stickyNotes.id, there()))
      .returning()
      .get()
  // Another round when the note in the way was removed between the two.
  for (let round = 0; round < 3; round += 1) {
    const row = (await add()) ?? (await change())
    if (row) return toStickyNoteView(row)
  }
  throw new Error('A sticky note was neither added nor changed')
}

export async function createStickyNote(
  database: D1Database,
  {
    id,
    userId,
    deck,
    input,
    now,
  }: OwnedNote & {
    deck: DeckSnapshot
    input: CreateStickyNote
    now: number
  },
) {
  return saveNote(database, {
    id,
    user_id: userId,
    target_kind: 'deck',
    deck_id: deck.deckId,
    slide_slug: deck.slug,
    slide_title: deck.title,
    author_handle: deck.authorHandle,
    page: input.page,
    note: input.note,
    color: input.color,
    created_at: now,
    updated_at: now,
  })
}

export async function listStickyNotesOfDeck(
  database: D1Database,
  { userId, deckId }: { userId: string; deckId: string },
) {
  const rows = await drizzle(database)
    .select()
    .from(stickyNotes)
    .where(
      and(eq(stickyNotes.user_id, userId), eq(stickyNotes.deck_id, deckId)),
    )
    .orderBy(
      asc(stickyNotes.page),
      asc(stickyNotes.created_at),
      asc(stickyNotes.id),
    )
  return rows.map(toStickyNoteView)
}

function ownedNote({ userId, id }: OwnedNote) {
  return and(eq(stickyNotes.user_id, userId), eq(stickyNotes.id, id))
}

export async function updateStickyNote(
  database: D1Database,
  {
    userId,
    id,
    patch,
    now,
  }: OwnedNote & { patch: UpdateStickyNote; now: number },
) {
  const row = await drizzle(database)
    .update(stickyNotes)
    .set({ note: patch.note, color: patch.color, updated_at: now })
    .where(ownedNote({ userId, id }))
    .returning()
    .get()
  return row ? toStickyNoteView(row) : null
}

export async function removeStickyNote(database: D1Database, owner: OwnedNote) {
  const result = await drizzle(database)
    .delete(stickyNotes)
    .where(ownedNote(owner))
  return result.meta.changes > 0
}

export async function createExternalNote(
  database: D1Database,
  userId: string,
  id: string,
  document: { url: string; title: string; author: string },
  input: Pick<CreateStickyNote, 'note' | 'color'>,
  now: number,
) {
  return saveNote(database, {
    id,
    user_id: userId,
    target_kind: 'external',
    external_url: document.url,
    slide_title: document.title,
    author_handle: document.author,
    note: input.note,
    color: input.color,
    created_at: now,
    updated_at: now,
  })
}

export async function listExternalNotes(
  database: D1Database,
  userId: string,
  url: string,
) {
  const rows = await drizzle(database)
    .select()
    .from(stickyNotes)
    .where(
      and(
        sql`${stickyNotes.target_kind} = 'external'`,
        eq(stickyNotes.user_id, userId),
        eq(stickyNotes.external_url, url),
      ),
    )
    .orderBy(asc(stickyNotes.created_at), asc(stickyNotes.id))
  return rows.map(toStickyNoteView)
}
