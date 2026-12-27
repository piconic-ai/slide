import { externalNoteDocument } from './external-store'
import { availability, externalAvailability } from './availability'
import type { Look } from './list'
import type { UpdatedListNote } from './export'
import { and, eq, isNotNull } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import {
  accounts,
  decks,
  deployments,
  profiles,
  stickyNotes,
  suspensions,
} from '../db/schema'
import { chosenColoursSchema } from '../decks/chosen-colours'
import { readyListedVersion } from '../share/listed-source-store'
import { listedDeck } from '../site/listed-slide'

async function deckNotes(database: D1Database, userId: string) {
  const rows = await drizzle(database)
    .select({
      id: stickyNotes.id,
      deckId: stickyNotes.deck_id,
      page: stickyNotes.page,
      note: stickyNotes.note,
      color: stickyNotes.color,
      markedAt: stickyNotes.marked_at,
      createdAt: stickyNotes.created_at,
      updatedAt: stickyNotes.updated_at,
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
      coverPath: deployments.cover_path,
      title: deployments.title,
      colours: decks.colours,
      authorName: profiles.name,
    })
    .from(stickyNotes)
    .leftJoin(decks, eq(decks.id, stickyNotes.deck_id))
    .leftJoin(accounts, eq(accounts.user_id, decks.owner_user_id))
    .leftJoin(suspensions, eq(suspensions.user_id, decks.owner_user_id))
    .leftJoin(profiles, eq(profiles.user_id, decks.owner_user_id))
    .leftJoin(deployments, readyListedVersion)
    .where(
      and(
        eq(stickyNotes.user_id, userId),
        eq(stickyNotes.target_kind, 'deck'),
        isNotNull(stickyNotes.deck_id),
      ),
    )
  return rows.map(
    ({
      id,
      deckId,
      page,
      note,
      color,
      markedAt,
      createdAt,
      updatedAt,
      snapshot,
      ...current
    }) => {
      const slide = availability(snapshot, current)
      const look: Look =
        slide.kind === 'readable' && 'handle' in slide
          ? {
              kind: 'open',
              deckId: deckId!,
              slide: listedDeck({
                deckId: deckId!,
                handle: slide.handle,
                slug: slide.slug,
                title: slide.title,
                colours: chosenColoursSchema.parse(current.colours),
                authorName: current.authorName,
                deploymentId: current.deploymentId!,
                coverPath: current.coverPath,
              }),
            }
          : { kind: 'closed' }
      return {
        id,
        deckId: deckId!,
        page,
        note,
        color,
        marked: markedAt !== null,
        createdAt,
        updatedAt,
        slide,
        look,
      }
    },
  )
}

export async function listStickyNotesOfUser(
  db: D1Database,
  userId: string,
  origin: string,
): Promise<UpdatedListNote[]> {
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
  const notes: UpdatedListNote[] = [...decks]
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
      marked: row.marked_at !== null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      look:
        current.kind === 'readable'
          ? { kind: 'open', slide: current.slide, deckId: current.deckId }
          : { kind: 'closed' },
      slide: externalAvailability(
        { title: row.slide_title, author: row.author_handle },
        current,
      ),
    })
  }
  return notes
}
