import { and, countDistinct, desc, eq, isNull, ne, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/sqlite-core'
import { drizzle } from 'drizzle-orm/d1'
import { z } from 'zod'
import {
  accounts,
  articleCitations,
  articles,
  citations,
  decks,
  deployments,
  profiles,
} from '../db/schema'
import { deckSlugSchema } from '../decks/deck-id'
import { notBlockedByOf } from '../blocks/store'
import { notMutedByOf } from '../mutes/store'
import { notHiddenOf } from '../publication/takedown-store'
import { handleSchema } from '../share/handle'

/**
 * Which side of the pairs a profile lists: `cited` are the pairs whose cited
 * deck is the author's, `citing` those whose citing deck is.
 */
export type PairSide = 'citing' | 'cited'

/** How many rows one page of a profile's citation list shows. */
export const PAIRS_PER_PAGE = 50

const rowSchema = z.object({
  /** The deck on the other side: the one that is not the author's. */
  handle: handleSchema,
  slug: deckSlugSchema,
  title: z.string().nullable(),
  authorName: z.string().nullable(),
  deploymentId: z.string(),
  coverPath: z.string().nullable(),
  /** The title of the author's own deck of the pair. */
  ownTitle: z.string().nullable(),
  /** The slug of the author's own deck, which names it without a title. */
  ownSlug: deckSlugSchema,
  /** The day the pair began, in seconds. */
  at: z.number().int(),
})
/** One pair of a profile's list, seen from the author's side. */
export type PairRow = Readonly<z.infer<typeof rowSchema>>

/**
 * The citation pairs (citing deck -> cited deck) a reader may see, each once
 * however many places the citing deck links the cited one. This is the one
 * place that decides which pairs count, for the lists, the profile's numbers
 * and the cards' numbers alike (F24-AC25 to F24-AC28):
 *
 * - the citing deck counts through its public version only; both decks are
 *   public, not deleted, not hidden and not owned by a suspended author;
 * - decks of one author never pair;
 * - the owner of the deck on the far side from the profile is not someone
 *   the viewer muted or blocked.
 *
 * The day of a pair is the day the citing deck's public version became
 * ready. A published article's links join as a second source of the same
 * pairs; the pair is then the earliest of its days.
 */
function pairs(
  database: D1Database,
  viewer: string | null,
  side: PairSide,
  handles?: readonly string[],
) {
  const citing = alias(decks, 'citing_deck')
  const citingVersion = alias(deployments, 'citing_version')
  const citingAuthor = alias(accounts, 'citing_author')
  const cited = alias(decks, 'cited_deck')
  const citedVersion = alias(deployments, 'cited_version')
  const citedAuthor = alias(accounts, 'cited_author')
  const far = side === 'cited' ? citing : cited
  const farAuthor = side === 'cited' ? citingAuthor : citedAuthor
  const farVersion = side === 'cited' ? citingVersion : citedVersion
  const near = side === 'cited' ? cited : citing
  const nearVersion = side === 'cited' ? citedVersion : citingVersion
  const db = drizzle(database)
  // Where a deck links to another: its versions' HTML, and its article while
  // that is published. Which deck counts as citing, and through which
  // version, is decided below, once, for both.
  // Both sources index target_handle. Filtering before UNION avoids reading
  // unrelated citations when only the counts for listed authors are needed.
  const targets = handles
    ? sql`WITH targets(handle) AS (VALUES ${sql.join(
        handles.map((handle) => sql`(${handle})`),
        sql`,`,
      )})`
    : sql.empty()
  const targetFilter = handles
    ? sql`WHERE target_handle IN (SELECT handle FROM targets)`
    : sql.empty()
  const links = sql`(
    ${targets}
    SELECT v.deck_id, c.deployment_id AS version_id, c.target_handle, c.target_slug
    FROM ${citations} c
    INNER JOIN ${deployments} v ON v.id = c.deployment_id
    ${targetFilter}
    UNION
    SELECT ac.deck_id, NULL, ac.target_handle, ac.target_slug
    FROM ${articleCitations} ac
    INNER JOIN ${articles} a ON a.deck_id = ac.deck_id AND a.status = 'published'
    ${targetFilter}
  ) AS pair_links`
  const linkRows = db
    .select({
      handle: farAuthor.handle,
      slug: far.slug,
      title: farVersion.title,
      authorName: profiles.name,
      deploymentId: farVersion.id,
      coverPath: farVersion.cover_path,
      ownTitle: nearVersion.title,
      ownSlug: near.slug,
      at: citingVersion.ready_at,
      citedHandle: citedAuthor.handle,
      citedSlug: cited.slug,
      // Aggregates: for one pair they are 1, over a group they count.
      pairs: countDistinct(sql`${citing.id} || '/' || ${cited.id}`),
      citingDecks: countDistinct(citing.id),
    })
    .from(links)
  const linkedSource = eq(citing.id, sql`pair_links.deck_id`)
  const withCiting = handles
    ? linkRows.crossJoin(citing)
    : linkRows.innerJoin(citing, linkedSource)
  const fromLinks = withCiting
    .innerJoin(
      citingVersion,
      and(
        eq(citingVersion.id, citing.public_deployment_id),
        eq(citingVersion.deck_id, citing.id),
        eq(citingVersion.state, 'ready'),
        // A link in a version's files counts only through the public version;
        // a link in the article (no version) counts through whichever is.
        sql`(pair_links.version_id IS NULL OR pair_links.version_id = ${citingVersion.id})`,
      ),
    )
    .innerJoin(citingAuthor, eq(citingAuthor.user_id, citing.owner_user_id))
    .innerJoin(
      citedAuthor,
      eq(citedAuthor.handle, sql`pair_links.target_handle`),
    )
  const linkedTarget = and(
    eq(cited.owner_user_id, citedAuthor.user_id),
    eq(cited.slug, sql`pair_links.target_slug`),
  )
  // For bounded card counts, resolve only the decks that the indexed links
  // target. An unconstrained join can instead scan every non-deleted deck.
  const withCited = handles
    ? fromLinks.crossJoin(cited)
    : fromLinks.innerJoin(cited, linkedTarget)
  const base = withCited
    .innerJoin(
      citedVersion,
      and(
        eq(citedVersion.id, cited.public_deployment_id),
        eq(citedVersion.deck_id, cited.id),
        eq(citedVersion.state, 'ready'),
      ),
    )
    .leftJoin(profiles, eq(profiles.user_id, farAuthor.user_id))
  const visible = and(
    handles ? and(linkedSource, linkedTarget) : undefined,
    isNull(citing.deleted_at),
    isNull(cited.deleted_at),
    ne(citing.owner_user_id, cited.owner_user_id),
    notHiddenOf(citing),
    notHiddenOf(cited),
    notMutedByOf(far, viewer),
    notBlockedByOf(far, viewer),
  )
  return {
    base,
    visible,
    far,
    farAuthor,
    farVersion,
    near,
    nearVersion,
    citing,
    cited,
    citedAuthor,
    citingVersion,
  }
}

type PairQuery = Readonly<{
  side: PairSide
  /** The profile author, whose side of the pairs is listed. */
  author: string
  /** The signed-in reader, whose mutes shape what they see. */
  viewer: string | null
}>

/** One page of a profile's list of pairs, the newest pair first. */
export async function listPairs(
  database: D1Database,
  query: PairQuery & Readonly<{ limit: number; offset: number }>,
): Promise<PairRow[]> {
  const p = pairs(database, query.viewer, query.side)
  const rows = await p.base
    .where(and(p.visible, eq(p.near.owner_user_id, query.author)))
    .groupBy(p.citing.id, p.cited.id)
    .orderBy(desc(p.citingVersion.ready_at), p.citing.id, p.cited.id)
    .limit(query.limit)
    .offset(query.offset)
  return rowSchema.array().parse(rows)
}

/** How many pairs the profile's list shows to this reader, over all pages. */
export async function countPairs(
  database: D1Database,
  query: PairQuery,
): Promise<number> {
  const p = pairs(database, query.viewer, query.side)
  const row = await p.base
    .where(and(p.visible, eq(p.near.owner_user_id, query.author)))
    .get()
  return row?.pairs ?? 0
}

const countedSchema = z.object({
  citedHandle: z.string(),
  citedSlug: z.string(),
  citingDecks: z.number().int(),
})

/**
 * How many decks cite each public deck of the given authors, as this reader
 * may see them, by `handle/slug`. A deck nobody cites has no entry. It counts
 * the same pairs a profile counts, so a card's number and a list agree.
 */
export async function readCitedCounts(
  database: D1Database,
  handles: readonly string[],
  viewer: string | null,
): Promise<ReadonlyMap<string, number>> {
  // D1 binds at most 100 values to a statement: ask for a few authors at a
  // time, each once however many of their decks are on the page.
  const unique = [...new Set(handles)]
  const found = await Promise.all(
    Array.from(
      { length: Math.ceil(unique.length / HANDLES_PER_QUERY) },
      (_, i) =>
        readCitedCountsOf(
          database,
          unique.slice(i * HANDLES_PER_QUERY, (i + 1) * HANDLES_PER_QUERY),
          viewer,
        ),
    ),
  )
  return new Map(found.flatMap((counts) => [...counts]))
}

/** Leave room for the viewer and the visibility predicates in the same statement. */
const HANDLES_PER_QUERY = 40

async function readCitedCountsOf(
  database: D1Database,
  handles: readonly string[],
  viewer: string | null,
): Promise<ReadonlyMap<string, number>> {
  const p = pairs(database, viewer, 'cited', handles)
  const rows = await p.base
    .where(p.visible)
    .groupBy(p.citedAuthor.handle, p.cited.slug)
  return new Map(
    countedSchema
      .array()
      .parse(rows)
      .map((row) => [`${row.citedHandle}/${row.citedSlug}`, row.citingDecks]),
  )
}
