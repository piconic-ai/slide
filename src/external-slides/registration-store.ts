import { and, eq, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import { drizzle } from 'drizzle-orm/d1'
import { decks, externalSlides } from '../db/schema'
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

export async function registerExternalSlide(
  database: D1Database,
  source: Registration,
  options: Options,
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
        sql`${startsInWindow(owner, now)} < ${startsPerDay}`,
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
  const capCheck = db
    .select({
      allowed: sql<number>`CASE WHEN ${withinCap} THEN 1 ELSE 0 END`.as(
        'allowed',
      ),
    })
    .from(sql`(SELECT 1)`)
    .toSQL()
  const results = await database.batch([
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
    database.prepare(capCheck.sql).bind(...capCheck.params),
  ])
  if (results[0]?.meta.changes) return { kind: 'created', slug, id } as const
  const existing = z
    .object({ owner: z.string(), slug: z.string(), id: z.string() })
    .optional()
    .parse(results.at(-2)?.results[0])
  if (existing) {
    return existing.owner === owner
      ? ({ kind: 'existing', slug: existing.slug } as const)
      : ({ kind: 'claimed', id: existing.id } as const)
  }
  const quota = z
    .object({ allowed: z.union([z.literal(0), z.literal(1)]) })
    .parse(results.at(-1)?.results[0])
  if (quota.allowed === 0) return { kind: 'new_author_limit' } as const
  return { kind: 'daily_starts_exceeded' } as const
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
