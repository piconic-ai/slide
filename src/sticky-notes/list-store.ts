import { externalNoteDocument } from './external-store'
import { externalAvailability } from './availability'
import type { ListNote } from './list'
import { and, eq, isNotNull } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import {
  accounts,
  decks,
  deployments,
  stickyNotes,
  suspensions,
} from '../db/schema'
import { readyListedVersion } from '../share/listed-source-store'
import { availability } from './availability'

async function deckNotes(database: D1Database, userId: string) {
  const rows = await drizzle(database)
    .select({
      id: stickyNotes.id,
      deckId: stickyNotes.deck_id,
      page: stickyNotes.page,
      note: stickyNotes.note,
      color: stickyNotes.color,
      createdAt: stickyNotes.created_at,
      snapshot: {
        title: stickyNotes.slide_title,
        authorHandle: stickyNotes.author_handle,
        slug: stickyNotes.slide_slug,
      },
      hiddenAt: decks.hidden_at,
      deletedAt: decks.deleted_at,
      slug: decks.slug,
      handle: accounts.handle,
      suspendedUser: suspensions.user_id,
      deploymentId: deployments.id,
      title: deployments.title,
    })
    .from(stickyNotes)
    .leftJoin(decks, eq(decks.id, stickyNotes.deck_id))
    .leftJoin(accounts, eq(accounts.user_id, decks.owner_user_id))
    .leftJoin(suspensions, eq(suspensions.user_id, decks.owner_user_id))
    .leftJoin(deployments, readyListedVersion)
    .where(
      and(
        eq(stickyNotes.user_id, userId),
        eq(stickyNotes.target_kind, 'deck'),
        isNotNull(stickyNotes.deck_id),
      ),
    )
  return rows.map(
    ({ id, deckId, page, note, color, createdAt, snapshot, ...current }) => ({
      id,
      deckId: deckId!,
      page,
      note,
      color,
      createdAt,
      slide: availability(snapshot, current),
    }),
  )
}

export async function listStickyNotesOfUser(
  db: D1Database,
  userId: string,
  origin: string,
): Promise<ListNote[]> {
  const decks = await deckNotes(db, userId)
  const external = await drizzle(db)
    .select()
    .from(stickyNotes)
    .where(
      and(
        eq(stickyNotes.user_id, userId),
        eq(stickyNotes.target_kind, 'external'),
      ),
    )
  const documents = new Map<
    string,
    Awaited<ReturnType<typeof externalNoteDocument>>
  >()
  const notes: ListNote[] = [...decks]
  for (const row of external) {
    const url = row.external_url
    if (!url) continue
    const current =
      documents.get(url) ??
      (await externalNoteDocument(db, url, origin, userId))
    documents.set(url, current)
    notes.push({
      externalUrl: url,
      id: row.id,
      note: row.note,
      page: null,
      color: row.color,
      createdAt: row.created_at,
      slide: externalAvailability(
        { title: row.slide_title, author: row.author_handle },
        current,
      ),
    })
  }
  return notes
}
