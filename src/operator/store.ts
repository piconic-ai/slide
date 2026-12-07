import { and, count, desc, eq, isNotNull, isNull, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { z } from 'zod'
import { PAGE_SIZE } from './pagination'
import { deckSlugSchema } from '../decks/deck-id'
import {
  accounts,
  decks,
  externalTalks,
  stickyNotes,
  suspensionRowSchema,
  suspensions,
} from '../db/schema'
import type { Suspension } from '../publication/suspension'
import type { Handle } from '../share/handle'
import { takedownFields } from '../publication/takedown-store'
import { parseTakedown, type Takedown } from '../publication/takedown'
import type { TakedownTarget } from './target'

export type HiddenPage = Readonly<{
  hidden: HiddenDeck[]
  /** Every deck hidden now, on all pages. */
  total: number
  /** The page shown, pulled back to the last one that exists. */
  page: number
  pages: number
}>

export type HiddenDeck = Readonly<{
  /** The key, for releasing. */
  deckId: string
  /** The name in the share URL. */
  slug: string
  handle: string
  takedown: Takedown
}>

const rowSchema = z.object({
  deckId: z.string(),
  slug: deckSlugSchema,
  handle: z.string(),
})

/**
 * One page of the decks hidden now, the most recently hidden first. Every
 * hidden deck is on some page, so each can be read and released.
 */
export async function listHiddenDecks(
  database: D1Database,
  requestedPage: number,
): Promise<HiddenPage> {
  const db = drizzle(database)
  const hiddenNow = and(isNotNull(decks.hidden_at), isNull(decks.deleted_at))
  const counted = await db
    .select({ total: count() })
    .from(decks)
    .innerJoin(accounts, eq(accounts.user_id, decks.owner_user_id))
    .where(hiddenNow)
    .get()
  const total = counted?.total ?? 0
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const page = Math.min(requestedPage, pages)
  const rows = await db
    .select({
      deckId: decks.id,
      slug: decks.slug,
      handle: accounts.handle,
      ...takedownFields,
    })
    .from(decks)
    .innerJoin(accounts, eq(accounts.user_id, decks.owner_user_id))
    .where(hiddenNow)
    .orderBy(desc(decks.hidden_at), decks.slug)
    .limit(PAGE_SIZE)
    .offset((page - 1) * PAGE_SIZE)
  const hidden = rows.flatMap((row) => {
    const takedown = parseTakedown(row)
    return takedown ? [{ ...rowSchema.parse(row), takedown }] : []
  })
  return { hidden, total, page, pages }
}

/** The live deck a share URL names, whatever its publication; else null. */
export async function findDeck(
  database: D1Database,
  target: TakedownTarget,
): Promise<string | null> {
  const row = await drizzle(database)
    .select({ id: decks.id })
    .from(decks)
    .innerJoin(accounts, eq(accounts.user_id, decks.owner_user_id))
    .where(
      and(
        eq(decks.slug, target.slug),
        eq(accounts.handle, target.handle),
        isNull(decks.deleted_at),
      ),
    )
    .get()
  return row?.id ?? null
}

export async function findAccount(
  database: D1Database,
  handle: Handle,
): Promise<string | null> {
  const row = await drizzle(database)
    .select({ userId: accounts.user_id })
    .from(accounts)
    .where(eq(accounts.handle, handle))
    .get()
  return row?.userId ?? null
}

export type SuspendedAccount = Readonly<{
  userId: string
  handle: string | null
  suspension: Suspension
}>

const suspendedAccountRowSchema = suspensionRowSchema.extend({
  handle: z.string().nullable(),
})

/**
 * Every suspended account, the most recently suspended first. The list is
 * the only way to release one, so none is cut off. Deleted accounts are
 * included: a suspension survives account deletion.
 */
export async function listSuspendedAccounts(
  database: D1Database,
): Promise<SuspendedAccount[]> {
  const rows = await drizzle(database)
    .select({
      user_id: suspensions.user_id,
      handle: accounts.handle,
      reason: suspensions.reason,
      suspended_at: suspensions.suspended_at,
      suspended_by: suspensions.suspended_by,
    })
    .from(suspensions)
    .leftJoin(accounts, eq(accounts.user_id, suspensions.user_id))
    .orderBy(desc(suspensions.suspended_at), suspensions.user_id)
  return rows.map((input) => {
    const row = suspendedAccountRowSchema.parse(input)
    return {
      userId: row.user_id,
      handle: row.handle,
      suspension: {
        suspendedAt: row.suspended_at,
        reason: row.reason,
        operator: row.suspended_by,
      },
    }
  })
}

export async function hideExternalTalk(
  database: D1Database,
  talkId: number,
  now: number,
) {
  const db = drizzle(database)
  const talk = await db
    .select({ url: externalTalks.normalized_url })
    .from(externalTalks)
    .where(eq(externalTalks.id, talkId))
    .get()
  if (!talk) return false
  // Readers' notes keep a snapshot of the title and presenter. Blanking it with
  // the takedown keeps them hidden even after the listing row is deleted.
  await db.batch([
    db
      .update(externalTalks)
      .set({ hidden_at: sql`coalesce(${externalTalks.hidden_at}, ${now})` })
      .where(eq(externalTalks.id, talkId)),
    db
      .update(stickyNotes)
      .set({ slide_title: '', author_handle: '' })
      .where(
        and(
          eq(stickyNotes.target_kind, 'external'),
          eq(stickyNotes.external_url, talk.url),
        ),
      ),
  ])
  return true
}
