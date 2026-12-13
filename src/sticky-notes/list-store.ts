import { externalNoteDocument } from './external-store'
import { availability, externalAvailability } from './availability'
import { noteLook, type ListNote } from './list'
import { and, eq, isNotNull } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import {
  accounts,
  decks,
  deployments,
  profiles,
  profilePictures,
  stickyNotes,
  suspensions,
} from '../db/schema'
import { readyListedVersion } from '../share/listed-source-store'
import { authorFaceFields } from '../profile/author-face-store'
import { authorAvatarUrl } from '../profile/face'

async function deckNotes(
  database: D1Database,
  userId: string,
  contentBase: URL | null,
) {
  const rows = await drizzle(database)
    .select({
      id: stickyNotes.id,
      deckId: stickyNotes.deck_id,
      page: stickyNotes.page,
      note: stickyNotes.note,
      color: stickyNotes.color,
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
      title: deployments.title,
      coverPath: deployments.cover_path,
      ...authorFaceFields,
    })
    .from(stickyNotes)
    .leftJoin(decks, eq(decks.id, stickyNotes.deck_id))
    .leftJoin(accounts, eq(accounts.user_id, decks.owner_user_id))
    .leftJoin(profiles, eq(profiles.user_id, accounts.user_id))
    .leftJoin(profilePictures, eq(profilePictures.user_id, accounts.user_id))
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
    ({
      id,
      deckId,
      page,
      note,
      color,
      createdAt,
      updatedAt,
      snapshot,
      ...current
    }) => {
      const slide = availability(snapshot, current)
      const look =
        slide.kind === 'readable'
          ? noteLook({
              kind: 'deck',
              contentBase,
              deploymentId: current.deploymentId!,
              coverPath: current.coverPath,
              page,
              avatarUrl: authorAvatarUrl({
                ...current,
                authorUserId: current.authorUserId!,
              }),
            })
          : noteLook(slide)
      return {
        id,
        deckId: deckId!,
        page,
        note,
        color,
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
  contentBase: URL | null,
): Promise<(ListNote & { updatedAt: number })[]> {
  const decks = await deckNotes(db, userId, contentBase)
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
  const notes: (ListNote & { updatedAt: number })[] = [...decks]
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
      updatedAt: row.updated_at,
      look: noteLook(
        current.kind === 'readable'
          ? { kind: 'external', listingId: current.listingId }
          : current,
      ),
      slide: externalAvailability(
        { title: row.slide_title, author: row.author_handle },
        current,
      ),
    })
  }
  return notes
}
