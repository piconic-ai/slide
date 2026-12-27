import { and, asc, eq, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { stickyNotes } from '../db/schema'
import { normalizedUrlOf } from '../links/normalize'
import {
  toStickyNoteView,
  type CreateStickyNote,
  type UpdateStickyNote,
} from './note'
import { viewerNoteOf } from './viewer-list'

type OwnedNote = { userId: string; id: string }
type DeckSnapshot = {
  deckId: string
  slug: string
  title: string
  authorHandle: string
}

/**
 * Adds a note, or changes the one this reader has there already, in one
 * statement. It names none of the indexes that keep one note a page, as Drizzle
 * would have it do: so it also runs on a database without them, and a later release
 * can drop them (F48-AC101).
 */
async function saveNote(
  database: D1Database,
  values: typeof stickyNotes.$inferInsert,
) {
  const row = await drizzle(database).get<
    typeof stickyNotes.$inferSelect | undefined
  >(sql`
    INSERT INTO sticky_notes (
      id, user_id, target_kind, deck_id, external_url, page, note, color,
      slide_title, author_handle, slide_slug, created_at, updated_at
    ) VALUES (
      ${values.id}, ${values.user_id}, ${values.target_kind},
      ${values.deck_id ?? null}, ${values.external_url ?? null},
      ${values.page ?? null}, ${values.note}, ${values.color},
      ${values.slide_title}, ${values.author_handle},
      ${values.slide_slug ?? null}, ${values.created_at}, ${values.updated_at}
    )
    ON CONFLICT DO UPDATE SET
      note = excluded.note,
      color = excluded.color,
      -- Refreshed like a new note's snapshot.
      slide_title = excluded.slide_title,
      author_handle = excluded.author_handle,
      slide_slug = excluded.slide_slug,
      updated_at = excluded.updated_at
    WHERE user_id = excluded.user_id
      AND deck_id IS excluded.deck_id
      AND external_url IS excluded.external_url
      AND page IS excluded.page
    RETURNING *`)
  if (!row) throw new Error('A sticky note was neither added nor changed')
  return toStickyNoteView(row)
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
  const { note, color, marked } = patch
  const row = await drizzle(database)
    .update(stickyNotes)
    .set({
      note,
      color,
      ...(marked !== undefined && { marked_at: marked ? now : null }),
      // To draw the marker is not to edit the note.
      ...((note ?? color) !== undefined && { updated_at: now }),
    })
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

/** What a reader noted on slides of another site; null without anyone signed in. */
export async function viewerNotesOn(
  database: D1Database,
  viewer: string | null,
  source: string,
) {
  if (!viewer) return null
  const notes = await listExternalNotes(
    database,
    viewer,
    normalizedUrlOf(source),
  )
  return notes.map(viewerNoteOf)
}
