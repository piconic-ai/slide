import { type SQL, and, eq, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import { drizzle } from 'drizzle-orm/d1'
import { authorshipDisputes, decks, externalSlides } from '../db/schema'
import { acceptanceSteps } from '../reports/authorship-store'
import { addLinkStatements } from '../links/store'
import type { PlacementCap } from '../uploads/new-author-limits'
import { countedNewSlides } from '../uploads/new-author-store'
import { startsInWindow } from '../uploads/start-store'
import type { FrameRefusal } from './frame-policy'
import type { Registration } from './registration'

type Options = Readonly<{
  owner: string
  now: number
  startsPerDay: number
  cap: PlacementCap | null
}>

/**
 * The guarded registration as one batch: the deck, its external slide and
 * its link are inserted only while the URL is free and the owner is within
 * the limits. `before` runs first in the same transaction and may free the
 * URL; `allowed` is the limit condition it can share.
 */
async function registrationBatch(
  database: D1Database,
  source: Registration,
  options: Options,
  before: (allowed: SQL) => readonly D1PreparedStatement[] = () => [],
) {
  const { owner, now, startsPerDay, cap } = options
  const db = drizzle(database)
  const id = crypto.randomUUID()
  const slug = 'external-' + id
  const claim = and(
    eq(externalSlides.normalized_url, source.normalized),
    isNull(externalSlides.released_at),
  )
  const withinCap =
    cap === null
      ? sql`1`
      : sql`${db.$count(decks, countedNewSlides(owner, cap))} < ${cap.perDay}`
  const withinStarts = sql`${startsInWindow(owner, now)} < ${startsPerDay}`
  const prefix = before(and(withinStarts, withinCap)!)
  const guard = db
    .select({
      id: sql<string>`${id}`.as('id'),
      slug: sql<string>`${slug}`.as('slug'),
      owner: sql<string>`${owner}`.as('owner'),
      created: sql<number>`${now}`.as('created'),
    })
    .from(sql`(SELECT 1)`)
    .where(
      and(
        withinStarts,
        withinCap,
        sql`NOT EXISTS (SELECT 1 FROM ${externalSlides} WHERE ${claim})`,
      ),
    )
    .toSQL()
  // Read the competing claim inside the same transaction as the guarded insert.
  const decision = db
    .select({
      owner: sql<string>`${decks.owner_user_id}`.as('owner'),
      id: decks.id,
      slug: decks.slug,
    })
    .from(externalSlides)
    .innerJoin(decks, eq(decks.id, externalSlides.deck_id))
    .where(claim)
    .toSQL()
  const limitCheck = db
    .select({
      allowed: sql<number>`CASE WHEN ${withinCap} THEN 1 ELSE 0 END`.as(
        'allowed',
      ),
      starts: sql<number>`CASE WHEN ${withinStarts} THEN 1 ELSE 0 END`.as(
        'starts',
      ),
    })
    .from(sql`(SELECT 1)`)
    .toSQL()
  const results = await database.batch([
    ...prefix,
    database
      .prepare(
        'INSERT INTO decks (id, slug, owner_user_id, created_at) ' + guard.sql,
      )
      .bind(...guard.params),
    database
      .prepare(`INSERT INTO external_slides (deck_id, source_url, normalized_url, title, original_title)
      SELECT id, ?, ?, ?, ? FROM decks WHERE id = ?`)
      .bind(source.link.url, source.normalized, source.title, source.title, id),
    ...addLinkStatements(database, {
      deckId: id,
      ownerUserId: owner,
      link: source.link,
      now,
    }),
    database.prepare(decision.sql).bind(...decision.params),
    database.prepare(limitCheck.sql).bind(...limitCheck.params),
  ])
  const existing = z
    .object({ owner: z.string(), slug: z.string(), id: z.string() })
    .optional()
    .parse(results.at(-2)?.results[0])
  const limits = z
    .object({
      allowed: z.union([z.literal(0), z.literal(1)]),
      starts: z.union([z.literal(0), z.literal(1)]),
    })
    .parse(results.at(-1)?.results[0])
  return {
    before: results.slice(0, prefix.length),
    created: results[prefix.length]?.meta.changes ? { slug, id } : null,
    existing,
    limits,
  }
}

export async function registerExternalSlide(
  database: D1Database,
  source: Registration,
  options: Options,
) {
  const { created, existing, limits } = await registrationBatch(
    database,
    source,
    options,
  )
  if (created) return { kind: 'created', ...created } as const
  if (existing) {
    return existing.owner === options.owner
      ? ({ kind: 'existing', slug: existing.slug } as const)
      : ({ kind: 'claimed', id: existing.id } as const)
  }
  if (limits.allowed === 0) return { kind: 'new_author_limit' } as const
  return { kind: 'daily_starts_exceeded' } as const
}

/**
 * Accepts the owner's proven dispute and registers the document as their
 * draft in one transaction (F47-AC54): the earlier registration is deleted
 * only when the owner is within the limits, so either both happen or
 * neither. `unavailable` when the dispute was decided or its registration
 * deleted meanwhile; nothing changes then either.
 */
export async function takeOverExternalSlide(
  database: D1Database,
  source: Registration,
  options: Options & { disputeId: string },
) {
  const db = drizzle(database)
  const { created, limits } = await registrationBatch(
    database,
    source,
    options,
    (allowed) =>
      acceptanceSteps(
        db,
        and(eq(authorshipDisputes.id, options.disputeId), allowed)!,
        options.now,
      ).map((step) => {
        const query = step.toSQL()
        return database.prepare(query.sql).bind(...query.params)
      }),
  )
  // Created without the acceptance only when the URL was freed meanwhile.
  if (created) return { kind: 'created', ...created } as const
  if (limits.allowed === 0) return { kind: 'new_author_limit' } as const
  if (limits.starts === 0) return { kind: 'daily_starts_exceeded' } as const
  return { kind: 'unavailable' } as const
}

export function recordFrameRefusal(
  database: D1Database,
  deckId: string,
  reason: FrameRefusal,
) {
  return drizzle(database)
    .update(externalSlides)
    .set({ frame_refusal: reason })
    .where(
      and(
        eq(externalSlides.deck_id, deckId),
        isNull(externalSlides.released_at),
      ),
    )
    .run()
}
