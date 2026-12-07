import { and, asc, eq } from 'drizzle-orm'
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
  const row = await drizzle(database)
    .insert(stickyNotes)
    .values({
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
    .returning()
    .get()
  return toStickyNoteView(row)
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
  document: { url: string; title: string; author: string },
  input: Pick<CreateStickyNote, 'note' | 'color'>,
  now: number,
) {
  const row = await drizzle(database)
    .insert(stickyNotes)
    .values({
      id: crypto.randomUUID(),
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
    .returning()
    .get()
  return toStickyNoteView(row)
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
      and(eq(stickyNotes.user_id, userId), eq(stickyNotes.external_url, url)),
    )
    .orderBy(asc(stickyNotes.created_at), asc(stickyNotes.id))
  return rows.map(toStickyNoteView)
}
