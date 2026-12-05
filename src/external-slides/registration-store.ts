import { and, eq, isNull, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { decks, externalSlides } from '../db/schema'
import { addLinkStatements } from '../links/store'
import type { PlacementCap } from '../uploads/new-author-limits'
import { countedNewSlides } from '../uploads/new-author-store'
import { startsInWindow } from '../uploads/start-store'
import type { Registration } from './registration'

type Options = Readonly<{
  owner: string
  now: number
  startsPerDay: number
  cap: PlacementCap | null
  frameRefusal: 'x-frame-options' | 'frame-ancestors' | null
}>

export async function registerExternalSlide(
  database: D1Database,
  source: Registration,
  options: Options,
) {
  const { owner, now, startsPerDay, cap, frameRefusal } = options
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
  const [insert] = await database.batch([
    database
      .prepare(
        'INSERT INTO decks (id, slug, owner_user_id, created_at) ' + guard.sql,
      )
      .bind(...guard.params),
    database
      .prepare(`INSERT INTO external_slides (deck_id, source_url, normalized_url, title, frame_refusal)
      SELECT id, ?, ?, ?, ? FROM decks WHERE id = ?`)
      .bind(source.link.url, source.normalized, source.title, frameRefusal, id),
    ...addLinkStatements(database, {
      deckId: id,
      ownerUserId: owner,
      link: source.link,
      now,
    }),
  ])
  if (insert?.meta.changes)
    return { kind: 'created', slug, frameRefusal } as const
  const existing = await db
    .select({ owner: decks.owner_user_id, slug: decks.slug })
    .from(externalSlides)
    .innerJoin(decks, eq(decks.id, externalSlides.deck_id))
    .where(claim)
    .get()
  if (existing) {
    return existing.owner === owner && existing.slug
      ? ({ kind: 'existing', slug: existing.slug } as const)
      : ({ kind: 'claimed' } as const)
  }
  if (
    cap &&
    (await db.$count(decks, countedNewSlides(owner, cap))) >= cap.perDay
  )
    return { kind: 'new_author_limit' } as const
  return { kind: 'daily_starts_exceeded' } as const
}
