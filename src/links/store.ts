import { and, asc, eq, isNull } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { decks, relatedLinkEvents, relatedLinks } from '../db/schema'
import type { EventRef } from '../events/event-url'
import { MAX_LINKS, type LinkInput, type LinkKind } from './link'
import { gatherKeyOf, linkHostOf } from './gather'
import { githubRepoUrlOf } from './github-repo'
import { normalizedUrlOf } from './normalize'
import { sanitizedUrlOf } from './sanitize'

export type StoredLink = Readonly<
  {
    id: string
    /** The address as the author added it: a record, never shown on a page. */
    url: string
    /** The sanitized address the link leads to and is shown as. */
    href: string
    /** Null when none was typed: the link shows its site name. */
    title: string | null
  } & (
    | { kind: Exclude<LinkKind, 'event'> }
    /** A talk of the event with this number. */
    | { kind: 'event'; eventId: number }
  )
>

/** A link's kind and what goes with it, as a change of kind is given. */
export type LinkKinding =
  | Readonly<{ kind: Exclude<LinkKind, 'event'> }>
  | Readonly<{ kind: 'event'; event: EventRef }>

/**
 * related_links.kind keeps its CHECK of three kinds, so a link of the kind
 * "event" is written 'other' there and has a row in related_link_events.
 */
const storedKind = (kind: LinkKind) => (kind === 'event' ? 'other' : kind)

/** A deck's links in the order they were added. */
export async function listLinks(
  database: D1Database,
  deckId: string,
): Promise<readonly StoredLink[]> {
  const rows = await drizzle(database)
    .select({
      id: relatedLinks.id,
      kind: relatedLinks.kind,
      url: relatedLinks.url,
      sanitized: relatedLinks.sanitized_url,
      title: relatedLinks.title,
      eventId: relatedLinkEvents.event_id,
    })
    .from(relatedLinks)
    .leftJoin(relatedLinkEvents, eq(relatedLinkEvents.link_id, relatedLinks.id))
    .where(eq(relatedLinks.deck_id, deckId))
    .orderBy(asc(relatedLinks.position))
    .all()
  return rows.map(({ eventId, kind, sanitized, ...stored }) => {
    const link = {
      ...stored,
      href: sanitized ?? hrefOfUnsanitized(stored.url),
    }
    return eventId === null
      ? { ...link, kind }
      : { ...link, kind: 'event' as const, eventId }
  })
}

/**
 * The address of a row the Worker before migration 0052 added, which has no
 * sanitized one. A stored url the parser cannot read is left as it is, as
 * before, rather than failing the whole page.
 */
function hrefOfUnsanitized(url: string): string {
  try {
    return sanitizedUrlOf(url)
  } catch {
    return url
  }
}

/** The decks of an owner that still exist. */
const liveDeckOf = (ownerUserId: string) =>
  and(eq(decks.owner_user_id, ownerUserId), isNull(decks.deleted_at))

// Whether the link ?1 is on the deck ?2 of the owner ?3, which still exists.
const OWNED_LINK = `EXISTS (
  SELECT 1 FROM related_links JOIN decks ON decks.id = related_links.deck_id
  WHERE related_links.id = ?1 AND related_links.deck_id = ?2
    AND decks.owner_user_id = ?3 AND decks.deleted_at IS NULL)`
// Whether the link ?1 is in.
const LINK_IN = 'EXISTS (SELECT 1 FROM related_links WHERE id = ?1)'

/**
 * The statements that make the link ?1 a talk of its event, each run only
 * when `guard` holds (its parameters come first, in the same numbers): the
 * event is made when it is new and the link is tied to it. The event is
 * given no name: its heading is read from the titles of its links on public
 * slides (F45-AC10).
 */
function tieToEvent(
  database: D1Database,
  input: Readonly<{
    guard: string
    params: readonly unknown[]
    event: EventRef
    now: number
  }>,
): D1PreparedStatement[] {
  const { guard, params, event, now } = input
  // The event's fields follow the guard's parameters.
  const at = (index: number) => `?${params.length + index}`
  const values = [
    ...params,
    event.key,
    event.service,
    event.ref,
    event.host,
    event.url,
    now,
  ]
  return [
    database
      .prepare(
        `INSERT INTO events (key, service, ref, host, url, created_at)
        SELECT ${at(1)}, ${at(2)}, ${at(3)}, ${at(4)}, ${at(5)}, ${at(6)}
        WHERE ${guard}
        ON CONFLICT (key) DO NOTHING`,
      )
      .bind(...values),
    database
      .prepare(
        `INSERT INTO related_link_events (link_id, event_id, host, created_at)
        SELECT ?1, id, ${at(3)}, ${at(2)} FROM events WHERE key = ${at(1)} AND ${guard}`,
      )
      .bind(...params, event.key, now, event.linkHost),
  ]
}

export type AddResult = 'added' | 'duplicate' | 'full' | 'missing'

type AddLinkInput = Readonly<{
  deckId: string
  ownerUserId: string
  link: LinkInput
  now: number
  /** The id the link is kept under, for a caller that reads it back. */
  linkId?: string
}>

export function addLinkStatements(database: D1Database, input: AddLinkInput) {
  const { deckId, ownerUserId, link, now } = input
  const linkId = input.linkId ?? crypto.randomUUID()
  const normalized = normalizedUrlOf(link.url)
  const insert = database
    .prepare(
      `INSERT INTO related_links (id, deck_id, kind, url, normalized_url, sanitized_url, title, position, created_at, gather_key, link_host, repo_url)
      SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7,
        (SELECT coalesce(max(position), 0) + 1 FROM related_links WHERE deck_id = ?2),
        ?8, ?11, ?12, ?13
      WHERE EXISTS (
        SELECT 1 FROM decks
        WHERE id = ?2 AND owner_user_id = ?9 AND deleted_at IS NULL)
      AND NOT EXISTS (
        SELECT 1 FROM related_links WHERE deck_id = ?2 AND normalized_url = ?5)
      AND (SELECT count(*) FROM related_links WHERE deck_id = ?2) < ?10`,
    )
    .bind(
      linkId,
      deckId,
      storedKind(link.kind),
      link.url,
      normalized,
      sanitizedUrlOf(link.url),
      link.title,
      now,
      ownerUserId,
      MAX_LINKS,
      gatherKeyOf(link.url),
      linkHostOf(link.url),
      githubRepoUrlOf(link.url),
    )
  return [
    insert,
    ...(link.kind === 'event'
      ? tieToEvent(database, {
          guard: LINK_IN,
          params: [linkId],
          event: link.event,
          now,
        })
      : []),
  ]
}

/**
 * Adds a link to the owner's deck, last in order. One statement checks the
 * owner, the deck, that the deck has no link of the same compared form and
 * the limit, so two adds at once cannot pass the limit nor keep one address
 * twice. A foreign, deleted or unknown deck is 'missing' alike, whatever it
 * holds. A link the deck has already is 'duplicate' even at the limit
 * (F27-AC49): that is what the author needs to know.
 * A link of the kind "event" is tied to its event in the same batch, and
 * only once it is in.
 */
export async function addLink(
  database: D1Database,
  input: AddLinkInput,
): Promise<AddResult> {
  const { deckId, ownerUserId, link } = input
  const db = drizzle(database)
  const normalized = normalizedUrlOf(link.url)
  const [result] = await database.batch(addLinkStatements(database, input))
  if (!result) throw new Error('The link was not inserted')
  if (result.meta.changes > 0) return 'added'
  const deck = await drizzle(database)
    .select({ id: decks.id })
    .from(decks)
    .where(and(eq(decks.id, deckId), liveDeckOf(ownerUserId)))
    .get()
  if (!deck) return 'missing'
  const same = await db
    .select({ id: relatedLinks.id })
    .from(relatedLinks)
    .where(
      and(
        eq(relatedLinks.deck_id, deckId),
        eq(relatedLinks.normalized_url, normalized),
      ),
    )
    .get()
  return same ? 'duplicate' : 'full'
}

/**
 * Changes the kind of one link of the owner's deck. The link leaves the event
 * it was in, and joins the event its address stands for when it becomes an
 * event, in one batch. Anything else is 'missing'.
 */
export async function setLinkKind(
  database: D1Database,
  input: Readonly<{
    deckId: string
    ownerUserId: string
    linkId: string
    kinding: LinkKinding
    now: number
  }>,
): Promise<'changed' | 'missing'> {
  const { linkId, kinding, now } = input
  const params = [linkId, input.deckId, input.ownerUserId]
  const [, update] = await database.batch([
    database
      .prepare(
        `DELETE FROM related_link_events WHERE link_id = ?1 AND ${OWNED_LINK}`,
      )
      .bind(...params),
    database
      .prepare(
        `UPDATE related_links SET kind = ?4 WHERE id = ?1 AND ${OWNED_LINK}`,
      )
      .bind(...params, storedKind(kinding.kind)),
    ...(kinding.kind === 'event'
      ? tieToEvent(database, {
          guard: OWNED_LINK,
          params,
          event: kinding.event,
          now,
        })
      : []),
  ])
  if (!update) throw new Error('The kind was not updated')
  return update.meta.changes > 0 ? 'changed' : 'missing'
}

/** Removes one link of the owner's deck, and its tie to an event. Anything else is 'missing'. */
export async function removeLink(
  database: D1Database,
  input: Readonly<{ deckId: string; ownerUserId: string; linkId: string }>,
): Promise<'removed' | 'missing'> {
  const params = [input.linkId, input.deckId, input.ownerUserId]
  const [, result] = await database.batch([
    database
      .prepare(
        `DELETE FROM related_link_events WHERE link_id = ?1 AND ${OWNED_LINK}`,
      )
      .bind(...params),
    database
      .prepare(`DELETE FROM related_links WHERE id = ?1 AND ${OWNED_LINK}`)
      .bind(...params),
  ])
  if (!result) throw new Error('The link was not removed')
  return result.meta.changes > 0 ? 'removed' : 'missing'
}

/**
 * The hosts the links of an event were written with, once each: the groups
 * a connpass event was named under. A community is matched against these,
 * not against one host of the event.
 */
export async function listEventLinkHosts(
  database: D1Database,
  eventId: number,
): Promise<ReadonlySet<string>> {
  const rows = await drizzle(database)
    .selectDistinct({ host: relatedLinkEvents.host })
    .from(relatedLinkEvents)
    .where(eq(relatedLinkEvents.event_id, eventId))
    .all()
  return new Set(rows.map((row) => row.host))
}
