import { and, desc, eq, isNull } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { decks, deployments } from '../db/schema'
import { deckColours } from '../decks/chosen-colours'
import type { SlideColours } from '../decks/slide-colours'
import { publicationFields, putInOrder } from '../publication/store'
import {
  parseDeckPublication,
  type DeckPublication,
} from '../publication/state'
import { notHidden } from '../publication/takedown-store'
import type { ReadyVersion } from './owner-view'

/** The newest received versions the owner's viewer lists. */
const VERSIONS_LOOKED_AT = 50

export type OwnerDeck = Readonly<{
  deckId: string
  state: DeckPublication
  /** Received versions, the newest first. */
  versions: readonly ReadyVersion[]
  colours: SlideColours
}>

/**
 * The owner's live deck of that slug, as its owner's viewer needs it. Null
 * for a deck that is not the owner's, is deleted, or an operator hid; the
 * viewer then answers as it does for anyone else.
 */
export async function readOwnerDeck(
  database: D1Database,
  input: Readonly<{
    ownerUserId: string
    slug: string
    /** A version the address asks for, looked up on its own, however old. */
    requested: string | null
  }>,
): Promise<OwnerDeck | null> {
  const db = drizzle(database)
  const deck = await db
    .select({ id: decks.id, colours: decks.colours, ...publicationFields })
    .from(decks)
    .where(
      and(
        eq(decks.owner_user_id, input.ownerUserId),
        eq(decks.slug, input.slug),
        isNull(decks.deleted_at),
        notHidden,
      ),
    )
    .get()
  if (!deck) return null
  const versions = await db
    .select({ id: deployments.id, readyAt: deployments.ready_at })
    .from(deployments)
    .where(
      and(eq(deployments.deck_id, deck.id), eq(deployments.state, 'ready')),
    )
    .orderBy(desc(deployments.ready_at), desc(putInOrder))
    .limit(VERSIONS_LOOKED_AT)
  const listed = versions.map((row) => ({
    id: row.id,
    readyAt: row.readyAt ?? 0,
  }))
  const asked =
    input.requested && !listed.some((version) => version.id === input.requested)
      ? await readVersion(database, deck.id, input.requested)
      : null
  return {
    deckId: deck.id,
    state: parseDeckPublication(deck),
    versions: asked ? [...listed, asked] : listed,
    colours: deckColours(deck),
  }
}

/** One received version of the deck, or null. */
async function readVersion(
  database: D1Database,
  deckId: string,
  deploymentId: string,
): Promise<ReadyVersion | null> {
  const row = await drizzle(database)
    .select({ id: deployments.id, readyAt: deployments.ready_at })
    .from(deployments)
    .where(
      and(
        eq(deployments.id, deploymentId),
        eq(deployments.deck_id, deckId),
        eq(deployments.state, 'ready'),
      ),
    )
    .get()
  return row ? { id: row.id, readyAt: row.readyAt ?? 0 } : null
}

/** What the viewer shows of one received version of the deck. */
export async function readVersionCard(
  database: D1Database,
  deckId: string,
  deploymentId: string,
) {
  const row = await drizzle(database)
    .select({
      title: deployments.title,
      description: deployments.description,
      coverPath: deployments.cover_path,
    })
    .from(deployments)
    .where(
      and(
        eq(deployments.id, deploymentId),
        eq(deployments.deck_id, deckId),
        eq(deployments.state, 'ready'),
      ),
    )
    .get()
  return row ?? null
}
