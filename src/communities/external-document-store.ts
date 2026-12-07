import { and, desc, eq, isNull, or, sql, type SQL } from 'drizzle-orm'
import { embedPath } from '../embed/code'
import { readSharedDeployment } from '../share/store'
import { normalizedUrlOf } from '../links/normalize'
import { localDeckIdentity } from './linked-deck-url'
import { linkedDecks } from './linked-decks-store'
import { drizzle } from 'drizzle-orm/d1'
import { externalTalks, lumaEventAliases } from '../db/schema'
import {
  communityTalkKey,
  visibleStoredTalk,
} from './external-membership-store'
import { readableMeetingTalk } from './external-talk-input'

/** All public placements of this source, including when opened from a bookmark. */
async function visibleListings(
  database: D1Database,
  membership: SQL | undefined,
  viewer: string | null,
) {
  const rows = await drizzle(database)
    .select({
      id: externalTalks.id,
      linkedDeckId: externalTalks.linked_deck_id,
      title: externalTalks.title,
      presenter: externalTalks.presenter,
      url: externalTalks.url,
      playerUrl: externalTalks.player_url,
      presenterPostUrl: externalTalks.presenter_post_url,
      meetingUrl: externalTalks.meeting_url,
      key: communityTalkKey,
    })
    .from(externalTalks)
    .leftJoin(
      lumaEventAliases,
      eq(lumaEventAliases.alias_key, externalTalks.gather_key),
    )
    .where(and(membership, visibleStoredTalk(communityTalkKey, viewer)))
    .orderBy(desc(externalTalks.created_at), desc(externalTalks.id))
  return rows.filter(readableMeetingTalk)
}

export function externalDocumentListings(
  database: D1Database,
  key: string,
  viewer: string | null = null,
) {
  return visibleListings(
    database,
    eq(externalTalks.normalized_url, key),
    viewer,
  )
}

export async function readExternalDocument(
  database: D1Database,
  key: string,
  publicOrigin: string,
  viewer: string | null,
) {
  let exact = await externalDocumentListings(database, key, viewer)
  const normalized = normalizedUrlOf(key)
  if (!exact.length && normalized !== key) {
    key = normalized
    exact = await externalDocumentListings(database, key, viewer)
  }
  const registered = exact.find((row) => !row.linkedDeckId)
  if (!registered) return null
  const local = localDeckIdentity(registered.url, publicOrigin)
  const source =
    local && (await readSharedDeployment(database, local.handle, local.slug))
  if (
    !local ||
    !source ||
    !(await linkedDecks(database, [source.deckId], viewer)).has(source.deckId)
  )
    return { listings: exact, registered, source: null }

  // Older external rows carry no deck ID. Narrow them to this share path and
  // percent-encoded paths on a service origin, then use the share route parser.
  const matching = [...new Set([publicOrigin, 'https://slide.community'])].map(
    (origin) => {
      const root = normalizedUrlOf(new URL('/', origin).href)
      const stem = root + local.path.slice(1)
      const column = externalTalks.normalized_url
      return or(
        sql`${column} LIKE ${stem + '%'}`,
        sql`${column} LIKE ${root + '%'} AND instr(substr(${column}, 1, instr(${column} || '?', '?') - 1), '%') > 0`,
      )
    },
  )
  const rows = await visibleListings(
    database,
    or(
      eq(externalTalks.linked_deck_id, source.deckId),
      and(isNull(externalTalks.linked_deck_id), or(...matching)),
    ),
    viewer,
  )
  const listings = rows.filter(
    (row) =>
      row.linkedDeckId === source.deckId ||
      localDeckIdentity(row.url, publicOrigin)?.path === local.path,
  )
  if (
    !listings.some(
      (row) => !row.linkedDeckId && normalizedUrlOf(row.url) === key,
    )
  )
    return null
  return {
    registered,
    listings,
    source: {
      deckId: source.deckId,
      path: local.path,
      embedPath: embedPath(local.handle, local.slug, local.page),
    },
  }
}
