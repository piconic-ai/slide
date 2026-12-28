import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm'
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
 * Adds a note, and gives the one that is on its page then. That is another one where the
 * page had it already: nobody has seen its memo, and it stays (F48-AC140). It names none
 * of the indexes that keep one note a page, so that a later release can drop them
 * (F48-AC101).
 */
async function addNote(
  database: D1Database,
  values: typeof stickyNotes.$inferInsert,
) {
  const db = drizzle(database)
  const [, [row]] = await db.batch([
    db.insert(stickyNotes).values(values).onConflictDoNothing(),
    db
      .select()
      .from(stickyNotes)
      .where(
        and(
          eq(stickyNotes.user_id, values.user_id),
          sql`${stickyNotes.deck_id} IS ${values.deck_id ?? null}`,
          sql`${stickyNotes.external_url} IS ${values.external_url ?? null}`,
          sql`${stickyNotes.page} IS ${values.page ?? null}`,
        ),
      )
      .orderBy(desc(eq(stickyNotes.id, values.id)))
      .limit(1),
  ])
  if (!row) throw new Error('A sticky note was neither added nor found')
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
  return addNote(database, {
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

/**
 * Changes a note, and gives it as it is then; null where there is none. A memo that is
 * not the one the reader changed was written on another page since, and stays (F48-AC140).
 */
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
  const known =
    'was' in patch && patch.was !== undefined ? [patch.was, patch.note] : null
  const mine = ownedNote({ userId, id })
  const db = drizzle(database)
  const [, [row]] = await db.batch([
    db
      .update(stickyNotes)
      .set({
        note,
        color,
        ...(marked !== undefined && { marked_at: marked ? now : null }),
        // To draw the marker is not to edit the note.
        ...((note ?? color) !== undefined && { updated_at: now }),
      })
      .where(known ? and(mine, inArray(stickyNotes.note, known)) : mine),
    db.select().from(stickyNotes).where(mine),
  ])
  return row ? toStickyNoteView(row) : null
}

/**
 * Deletes a note, and gives what is there then: nothing, or the note with the memo that
 * was written on another page since the one that the reader emptied (F48-AC140). Says
 * whether there was any.
 */
export async function removeStickyNote(
  database: D1Database,
  owner: OwnedNote,
  was?: string,
) {
  const mine = ownedNote(owner)
  const db = drizzle(database)
  const [{ meta }, [row]] = await db.batch([
    db
      .delete(stickyNotes)
      .where(was === undefined ? mine : and(mine, eq(stickyNotes.note, was))),
    db.select().from(stickyNotes).where(mine),
  ])
  if (row) return { kind: 'there', note: toStickyNoteView(row) } as const
  return { kind: meta.changes > 0 ? 'deleted' : 'none' } as const
}

export async function createExternalNote(
  database: D1Database,
  userId: string,
  id: string,
  document: { url: string; title: string; author: string },
  input: Pick<CreateStickyNote, 'note' | 'color'>,
  now: number,
) {
  return addNote(database, {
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
