import {
  and,
  asc,
  eq,
  inArray,
  notInArray,
  sql,
  type AnyColumn,
  type SQL,
} from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { alias } from 'drizzle-orm/sqlite-core'
import { notHiddenOf } from '../publication/takedown-store'
import {
  communities,
  communityAdmins,
  communityFeedEvents,
  communityFollows,
  communityLinks,
  decks,
  deployments,
  events,
  communityRepoLinks,
  relatedLinkEvents,
  relatedLinks,
} from '../db/schema'
import {
  ownsHandle,
  takeHandle,
  type HandleOwner,
  type TakeHandleResult,
} from '../handles/store'
import { handleSchema, type Handle } from '../share/handle'
import type { CommunityColor } from '../site/cover-pattern'
import type { CommunityLink } from './link-rules'

/** The owner a community is in the shared table of handles. */
export const communityOwner = (communityId: number): HandleOwner => ({
  kind: 'community',
  id: String(communityId),
})

/** The links another community already holds, with that community's handle. */
export type LinkConflicts = ReadonlyMap<string, Handle>

/**
 * Of the given links, those another community holds, by URL, with its
 * handle (D-34). `except` is the community asking, whose own links are not
 * a conflict.
 */
export async function findLinkOwners(
  database: D1Database,
  urls: readonly string[],
  except: number | null = null,
): Promise<LinkConflicts> {
  if (urls.length === 0) return new Map()
  const placeholders = urls.map(() => '?').join(', ')
  const rows = await database
    .prepare(
      `SELECT links.url, handles.handle
       FROM (
         SELECT community_id, url FROM community_links
         UNION ALL
         SELECT community_id, url FROM community_repo_links
       ) AS links
       JOIN handles ON handles.owner_kind = 'community'
         AND handles.owner_id = CAST(links.community_id AS TEXT)
       WHERE links.url IN (${placeholders})
         AND (? IS NULL OR links.community_id <> ?)`,
    )
    .bind(...urls, except, except)
    .all<{ url: string; handle: string }>()
  return new Map(
    rows.results.map((row) => [row.url, handleSchema.parse(row.handle)]),
  )
}

const noneHeld = (urls: readonly string[]): SQL => {
  const values = sql.join(
    urls.map((url) => sql`${url}`),
    sql`, `,
  )
  return sql`NOT EXISTS (SELECT 1 FROM ${communityLinks} WHERE url IN (${values}))
    AND NOT EXISTS (SELECT 1 FROM ${communityRepoLinks} WHERE url IN (${values}))`
}

const insertLink = (
  communityId: number,
  link: CommunityLink,
  now: number,
  guard: SQL,
): SQL =>
  link.kind === 'github'
    ? sql`INSERT INTO ${communityRepoLinks} (community_id, url, created_at)
        SELECT ${communityId}, ${link.url}, ${now} WHERE ${guard}`
    : sql`INSERT INTO ${communityLinks} (community_id, url, kind, host, created_at)
    SELECT ${communityId}, ${link.url}, ${link.kind}, ${link.host}, ${now} WHERE ${guard}`

export type CreateCommunityResult =
  | Readonly<{ kind: 'created' }>
  | Readonly<{
      kind: 'handle'
      reason: Exclude<TakeHandleResult, 'claimed' | 'available'>
    }>
  | Readonly<{ kind: 'links'; conflicts: LinkConflicts }>

/**
 * Makes a community (D-30, D-31): its handle, its row, its one admin (the
 * one who made it), that admin's follow of it (F31-AC17) and its links, in
 * one batch through `takeHandle`, so a handle someone holds or let go of
 * in the last 90 days, or a link another community took in the meantime,
 * writes nothing. `id` is the community's
 * number, picked at random by the caller.
 */
export async function createCommunity(
  database: D1Database,
  input: Readonly<{
    id: number
    handle: Handle
    name: string
    color: CommunityColor
    links: readonly CommunityLink[]
    creator: string
    now: number
  }>,
): Promise<CreateCommunityResult> {
  const { id, handle, now } = input
  const urls = input.links.map((link) => link.url)
  const before = await findLinkOwners(database, urls)
  if (before.size > 0) return { kind: 'links', conflicts: before }
  const owner = communityOwner(id)
  const owns = ownsHandle(handle, owner)
  const taken = await takeHandle(database, {
    handle,
    owner,
    now,
    precondition: noneHeld(urls),
    rest: [
      sql`INSERT INTO ${communities} (id, name, color, created_at)
        SELECT ${id}, ${input.name}, ${input.color}, ${now} WHERE ${owns}`,
      sql`INSERT INTO ${communityAdmins} (community_id, user_id, added_at)
        SELECT ${id}, ${input.creator}, ${now} WHERE ${owns}`,
      sql`INSERT INTO ${communityFollows} (user_id, community_id, created_at)
        SELECT ${input.creator}, ${id}, ${now} WHERE ${owns}`,
      ...input.links.map((link) => insertLink(id, link, now, owns)),
    ],
  })
  if (taken === 'claimed') return { kind: 'created' }
  if (taken === 'available')
    return {
      kind: 'links',
      conflicts: await findLinkOwners(database, urls),
    }
  return { kind: 'handle', reason: taken }
}

/** A community's link as it is kept. */
export type StoredCommunityLink = CommunityLink & Readonly<{ id: number }>

/** A community's links, ordered by id within each table, repositories last. */
export async function listCommunityLinks(
  database: D1Database,
  communityId: number,
): Promise<readonly StoredCommunityLink[]> {
  const rows = await database
    .prepare(
      `SELECT id, kind, url, host, 0 AS source FROM community_links WHERE community_id = ?
       UNION ALL
       SELECT id, 'github', url, NULL, 1 FROM community_repo_links WHERE community_id = ?
       ORDER BY source, id`,
    )
    .bind(communityId, communityId)
    .all<Pick<StoredCommunityLink, 'id' | 'kind' | 'url' | 'host'>>()
  return rows.results.flatMap((row): StoredCommunityLink[] =>
    row.kind === 'luma' || row.kind === 'github'
      ? [{ id: row.id, kind: row.kind, url: row.url, host: null }]
      : row.host === null
        ? []
        : [{ id: row.id, kind: row.kind, url: row.url, host: row.host }],
  )
}

export type ReplaceLinksResult =
  | Readonly<{ kind: 'saved' }>
  | Readonly<{ kind: 'links'; conflicts: LinkConflicts }>

/**
 * Makes a community's links the given ones (D-35): links no longer given go,
 * with the feed events they brought; new ones are added; links kept stay as
 * they were. Its events follow at once, as they are matched by the links
 * when read. A link another community holds is not taken, and nothing is
 * changed.
 */
export async function replaceCommunityLinks(
  database: D1Database,
  input: Readonly<{
    communityId: number
    links: readonly CommunityLink[]
    now: number
  }>,
): Promise<ReplaceLinksResult> {
  const { communityId, now } = input
  const urls = input.links.map((link) => link.url)
  const conflicts = await findLinkOwners(database, urls, communityId)
  if (conflicts.size > 0) return { kind: 'links', conflicts }
  const db = drizzle(database)
  const siteUrls = input.links
    .filter((link) => link.kind !== 'github')
    .map((link) => link.url)
  const repoUrls = input.links
    .filter((link) => link.kind === 'github')
    .map((link) => link.url)
  const kept = and(
    eq(communityLinks.community_id, communityId),
    siteUrls.length === 0
      ? undefined
      : notInArray(communityLinks.url, siteUrls),
  )
  const gone = db
    .select({ id: communityLinks.id })
    .from(communityLinks)
    .where(kept)
  // Prepared statements, so that a link another community took in the
  // meantime fails its insert on the unique url in either table and undoes the whole batch.
  const prepared = (query: {
    toSQL: () => { sql: string; params: unknown[] }
  }) => {
    const { sql: text, params } = query.toSQL()
    return database.prepare(text).bind(...params)
  }
  const inserts = input.links.map((link) =>
    link.kind === 'github'
      ? database
          .prepare(
            `INSERT INTO community_repo_links (community_id, url, created_at)
           SELECT ?1, ?2, ?3 WHERE NOT EXISTS (
             SELECT 1 FROM community_repo_links WHERE url = ?2 AND community_id = ?1)`,
          )
          .bind(communityId, link.url, now)
      : database
          .prepare(
            `INSERT INTO community_links (community_id, url, kind, host, created_at)
        SELECT ?1, ?2, ?3, ?4, ?5
        WHERE NOT EXISTS (
          SELECT 1 FROM community_links WHERE url = ?2 AND community_id = ?1)`,
          )
          .bind(communityId, link.url, link.kind, link.host, now),
  )
  try {
    await database.batch([
      prepared(
        db
          .delete(communityFeedEvents)
          .where(inArray(communityFeedEvents.link_id, gone)),
      ),
      prepared(db.delete(communityLinks).where(kept)),
      prepared(
        db
          .delete(communityRepoLinks)
          .where(
            and(
              eq(communityRepoLinks.community_id, communityId),
              repoUrls.length === 0
                ? undefined
                : notInArray(communityRepoLinks.url, repoUrls),
            ),
          ),
      ),
      ...inserts,
    ])
  } catch (error) {
    // Another community took one of them in the meantime: nothing changed.
    const late = await findLinkOwners(database, urls, communityId)
    if (late.size > 0) return { kind: 'links', conflicts: late }
    throw error
  }
  return { kind: 'saved' }
}

const matchedDeck = alias(decks, 'matched_deck')
const matchedVersion = alias(deployments, 'matched_version')
const matchedLink = alias(relatedLinks, 'matched_link')

/**
 * That a related link is on a deck readers may open: public, its version
 * ready, not taken down, its author not stopped. Only such links say which
 * community an event is in, so a link on a private or hidden deck changes
 * nothing on public pages. Blocks and mutes depend on who looks, and are left
 * to the lists.
 */
export const onPublicDeck = (linkId: AnyColumn | SQL): SQL =>
  sql`EXISTS (SELECT 1 FROM ${relatedLinks} AS matched_link
    JOIN ${decks} AS matched_deck ON ${matchedDeck.id} = ${matchedLink.deck_id}
    JOIN ${deployments} AS matched_version ON ${matchedVersion.id} = ${matchedDeck.public_deployment_id}
      AND ${matchedVersion.deck_id} = ${matchedDeck.id}
      AND ${matchedVersion.state} = 'ready'
    WHERE ${matchedLink.id} = ${linkId} AND ${notHiddenOf(matchedDeck)})`

/**
 * The events of a community, as a condition on `events.id` (D-33): those
 * with a link on a public deck written on the host of one of its links (a
 * connpass event without a group is on connpass.com, which no community
 * holds), and those the feed of one of its Luma calendars lists. Matched
 * when read, so an event made after the community, or a link added or taken
 * away, counts at once (D-35). `communityId` may be a column, to match each
 * row's community.
 */
export const inCommunity = (
  communityId: number | AnyColumn,
  eventId: AnyColumn | SQL = events.id,
): SQL =>
  sql`${eventId} IN (
    SELECT matched.event_id FROM ${relatedLinkEvents} AS matched
      JOIN ${communityLinks} ON ${communityLinks.host} = matched.host
      WHERE ${communityLinks.community_id} = ${communityId}
        AND ${onPublicDeck(sql.raw('matched.link_id'))}
    UNION
    SELECT fed.id FROM ${events} AS fed
      JOIN ${communityFeedEvents} ON ${communityFeedEvents.event_key} = fed.key
      JOIN ${communityLinks} ON ${communityLinks.id} = ${communityFeedEvents.link_id}
      WHERE ${communityLinks.community_id} = ${communityId}
    UNION
    SELECT repo_tie.event_id FROM ${relatedLinkEvents} AS repo_tie
      JOIN ${relatedLinks} AS repo_link ON repo_link.id = repo_tie.link_id
      JOIN ${communityRepoLinks} AS repo ON repo.url = repo_link.repo_url
      WHERE repo.community_id = ${communityId}
        AND ${onPublicDeck(sql.raw('repo_tie.link_id'))})`

/**
 * The related links in a community, as the rows of a subquery that gives
 * `column` of each (F30-AC65). A link kept as an event is in when its event
 * is (`inCommunity`): by any public link to it, or by a calendar's feed. Any
 * other link is in when the host its address was written with
 * (`related_links.link_host`) is the host of one of the community's links:
 * `www.` is another host, and a link kept without its host (added by the
 * Worker before the column) is in none. Read when asked, so a community's
 * link added or taken away counts at once (F30-AC66).
 * A community holding a GitHub repository includes links whose
 * related_links.repo_url equals its repository URL (F30-AC89).
 * Repository membership never compares hostnames.
 */
const linksIn = (
  communityId: number | AnyColumn,
  column: 'id' | 'deck_id',
): SQL =>
  sql`SELECT ${sql.raw(`in_link.${column}`)} FROM ${relatedLinkEvents} AS in_tie
      JOIN ${relatedLinks} AS in_link ON in_link.id = in_tie.link_id
      WHERE ${inCommunity(communityId, sql.raw('in_tie.event_id'))}
    UNION
    SELECT ${sql.raw(`in_link.${column}`)} FROM ${communityLinks}
      JOIN ${relatedLinks} AS in_link ON in_link.link_host = ${communityLinks.host}
      WHERE ${communityLinks.community_id} = ${communityId}
        AND NOT EXISTS (SELECT 1 FROM ${relatedLinkEvents} AS in_tie
          WHERE in_tie.link_id = in_link.id)
    UNION
    SELECT ${sql.raw(`in_link.${column}`)} FROM ${communityRepoLinks} AS in_repo
      JOIN ${relatedLinks} AS in_link ON in_link.repo_url = in_repo.url
      WHERE in_repo.community_id = ${communityId}
        AND NOT EXISTS (SELECT 1 FROM ${relatedLinkEvents} AS in_tie
          WHERE in_tie.link_id = in_link.id)`

/**
 * That a related link, of any kind, is in the community: what a notice of
 * one link just added asks (F20-AC21).
 */
export const linkInCommunity = (
  communityId: number | AnyColumn,
  linkId: AnyColumn | SQL,
): SQL => sql`${linkId} IN (${linksIn(communityId, 'id')})`

/**
 * The communities a related link is in now (`linkInCommunity`): what a
 * change of its kind compares, so that only the communities the change puts
 * the slide into are told of it (F20-AC21).
 */
export async function listLinkCommunityIds(
  database: D1Database,
  linkId: string,
): Promise<readonly number[]> {
  const rows = await drizzle(database)
    .select({ id: communities.id })
    .from(communities)
    .where(linkInCommunity(communities.id, sql`${linkId}`))
    .all()
  return rows.map((row) => row.id)
}

/**
 * The slides in a community, as a condition on `decks.id` (F30-AC65): those
 * with a related link in it, of any kind. The one definition every list of a
 * community's slides reads: its tab of slides, the follow feeds, the profile
 * and the notices. Whether readers may open the slide is left to the list.
 * The viewer's "other talks" is of events only and keeps `inCommunity`.
 */
export const deckInCommunity = (
  communityId: number | AnyColumn,
  deckId: AnyColumn = decks.id,
): SQL => sql`${deckId} IN (${linksIn(communityId, 'deck_id')})`

/** The numbers of a community's events, whether or not any talk is public. */
export async function listCommunityEventIds(
  database: D1Database,
  communityId: number,
): Promise<readonly number[]> {
  const rows = await drizzle(database)
    .select({ id: events.id })
    .from(events)
    .where(inCommunity(communityId))
    .orderBy(asc(events.id))
    .all()
  return rows.map((row) => row.id)
}

/** A Luma calendar a community holds, for the work that reads its feed. */
export type FeedLink = Readonly<{
  linkId: number
  communityId: number
  url: string
}>

/** Every Luma calendar the communities hold, oldest first. */
export async function listFeedLinks(
  database: D1Database,
): Promise<readonly FeedLink[]> {
  return drizzle(database)
    .select({
      linkId: communityLinks.id,
      communityId: communityLinks.community_id,
      url: communityLinks.url,
    })
    .from(communityLinks)
    .where(eq(communityLinks.kind, 'luma'))
    .orderBy(asc(communityLinks.id))
    .all()
}

/**
 * Puts the events a Luma calendar's feed lists into its community (D-68), by
 * their keys (`eventRefOf(...).key`). Keys already there stay; an event the
 * feed no longer lists is not taken out. Nothing happens for a link that is
 * gone or is not a Luma calendar. For the work that reads the feeds.
 */
export async function addFeedEvents(
  database: D1Database,
  input: Readonly<{ linkId: number; keys: readonly string[]; now: number }>,
): Promise<void> {
  const keys = [...new Set(input.keys)]
  if (keys.length === 0) return
  const db = drizzle(database)
  const link = await db
    .select({ id: communityLinks.id })
    .from(communityLinks)
    .where(
      and(eq(communityLinks.id, input.linkId), eq(communityLinks.kind, 'luma')),
    )
    .get()
  if (!link) return
  // D1 binds at most 100 values a statement; a row takes three.
  for (let start = 0; start < keys.length; start += FEED_ROWS_PER_INSERT)
    await db
      .insert(communityFeedEvents)
      .values(
        keys.slice(start, start + FEED_ROWS_PER_INSERT).map((key) => ({
          link_id: link.id,
          event_key: key,
          added_at: input.now,
        })),
      )
      .onConflictDoNothing()
}

const FEED_ROWS_PER_INSERT = 30

/** Writes what an admin edits about a community: its name, description, color and other links. */
export async function updateCommunity(
  database: D1Database,
  input: Readonly<{
    communityId: number
    name: string
    description: string
    color: CommunityColor
    sites: readonly string[]
  }>,
): Promise<void> {
  await drizzle(database)
    .update(communities)
    .set({
      name: input.name,
      description: input.description,
      color: input.color,
      sites: JSON.stringify(input.sites),
    })
    .where(eq(communities.id, input.communityId))
}
