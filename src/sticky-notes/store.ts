import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { stickyNotes } from '../db/schema'
import { normalizedUrlOf } from '../links/normalize'
import {
  toStickyNoteView,
  type CreateStickyNote,
  type StickyNoteView,
  type UpdateStickyNote,
} from './note'
import { NOTES_PER_SLIDES } from './note-rules'
import { viewerNoteOf } from './viewer-list'

type OwnedNote = { userId: string; id: string }
type DeckSnapshot = {
  deckId: string
  slug: string
  title: string
  authorHandle: string
}

/**
 * What came of sticking a note: it is new, or one that the same sheet had made before is
 * there and stays as it is, or there are as many as fit on the slides. It is `full` as
 * well where the ID is that of a note on other slides, or of somebody else.
 */
export type Stuck =
  | Readonly<{ kind: 'new' | 'there'; note: StickyNoteView }>
  | Readonly<{ kind: 'full' }>

/** Counts and adds in one statement, so that two at once do not go over the limit. */
async function addNote(
  database: D1Database,
  values: typeof stickyNotes.$inferInsert,
): Promise<Stuck> {
  const db = drizzle(database)
  const { id, user_id: userId, deck_id = null, external_url = null } = values
  const slides =
    deck_id === null
      ? sql`external_url = ${external_url}`
      : sql`deck_id = ${deck_id}`
  const added = await db.get<typeof stickyNotes.$inferSelect | undefined>(sql`
    INSERT INTO sticky_notes (
      id, user_id, target_kind, deck_id, external_url, page, note, color,
      slide_title, author_handle, slide_slug, created_at, updated_at
    )
    SELECT
      ${id}, ${userId}, ${values.target_kind}, ${deck_id}, ${external_url},
      ${values.page ?? null}, ${values.note}, ${values.color},
      ${values.slide_title}, ${values.author_handle},
      ${values.slide_slug ?? null}, ${values.created_at}, ${values.updated_at}
    WHERE (
      SELECT count(*) FROM sticky_notes WHERE user_id = ${userId} AND ${slides}
    ) < ${NOTES_PER_SLIDES}
    ON CONFLICT DO NOTHING
    RETURNING *`)
  if (added) return { kind: 'new', note: toStickyNoteView(added) }
  const [there] = await db
    .select()
    .from(stickyNotes)
    .where(and(ownedNote({ userId, id }), slides))
  return there
    ? { kind: 'there', note: toStickyNoteView(there) }
    : { kind: 'full' }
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
      // As they were stuck, also within one second.
      sql`rowid`,
    )
  return rows.map(toStickyNoteView)
}

function ownedNote({ userId, id }: OwnedNote) {
  return and(eq(stickyNotes.user_id, userId), eq(stickyNotes.id, id))
}

/**
 * Changes a note, and gives it as it is then; null where there is none. A memo that is
 * not the one the reader changed was written on another page since, and stays (F48-AC144).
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
    .orderBy(asc(stickyNotes.created_at), sql`rowid`)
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
