import { routeOf } from '@/zero/shared'
import { and, eq, isNull, sql, type SQLWrapper } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import {
  events,
  externalTalks,
  lumaEventAliases,
  relatedLinkEvents,
  relatedLinks,
} from '../db/schema'
import { gatheredPageKey, linkTargetOf } from '../links/link-address'
import { listShownLinks } from '../links/link-page-store'
import { uniqueRelatedDocuments } from './external-document-related'
import {
  communityTalkKey,
  visibleStoredTalk,
} from './external-membership-store'
import { readableMeetingTalk } from './external-talk-input'
import { linkedDecks } from './linked-decks-store'
import { onPublicDeck } from './store'

/** JSON keeps the statement count and the D1 binding count independent of the number of meetings. */
const among = (column: SQLWrapper, values: Iterable<string>) =>
  sql`${column} IN (SELECT value FROM json_each(${JSON.stringify([...values])}))`

async function meetingMaterials(
  database: D1Database,
  keys: ReadonlySet<string>,
  viewer: string | null,
) {
  const db = drizzle(database)
  const targets = [...keys].map(linkTargetOf)
  const externalKeys = new Set(keys)
  for (const key of keys) {
    const url = new URL(key)
    if (url.pathname === routeOf('GET /') && !url.search && !url.hash) {
      externalKeys.add(url.origin)
      externalKeys.add(url.origin + '/')
    }
  }
  const eventKeys = targets.flatMap((target) => target.eventKey ?? [])
  const [eventLinks, rows] = await Promise.all([
    db
      .select({
        key: events.key,
        gatherKey: relatedLinks.gather_key,
        deckId: relatedLinks.deck_id,
      })
      .from(events)
      .leftJoin(
        relatedLinkEvents,
        and(
          eq(relatedLinkEvents.event_id, events.id),
          onPublicDeck(relatedLinkEvents.link_id),
        ),
      )
      .leftJoin(relatedLinks, eq(relatedLinks.id, relatedLinkEvents.link_id))
      .where(among(events.key, eventKeys)),
    db
      .select({
        id: externalTalks.id,
        url: externalTalks.url,
        title: externalTalks.title,
        presenter: externalTalks.presenter,
        meetingUrl: externalTalks.meeting_url,
        linkedDeckId: externalTalks.linked_deck_id,
      })
      .from(externalTalks)
      .leftJoin(
        lumaEventAliases,
        eq(lumaEventAliases.alias_key, externalTalks.gather_key),
      )
      .where(
        and(
          among(communityTalkKey, externalKeys),
          visibleStoredTalk(communityTalkKey, viewer),
        ),
      )
      .orderBy(externalTalks.created_at, externalTalks.id),
  ])
  const eventsWithDecks = new Set(
    eventLinks.filter((row) => row.deckId).map((row) => row.key),
  )
  const storedEvents = new Set(eventLinks.map((row) => row.key))
  const gathered = new Set(eventLinks.flatMap((row) => row.gatherKey ?? []))
  for (const target of targets) {
    if (target.eventKey && eventsWithDecks.has(target.eventKey)) continue
    gathered.add(
      gatheredPageKey(
        target,
        target.eventKey !== null && storedEvents.has(target.eventKey),
      ),
    )
  }
  const other = await db
    .selectDistinct({ deckId: relatedLinks.deck_id })
    .from(relatedLinks)
    .leftJoin(relatedLinkEvents, eq(relatedLinkEvents.link_id, relatedLinks.id))
    .where(
      and(
        isNull(relatedLinkEvents.link_id),
        among(relatedLinks.gather_key, gathered),
      ),
    )
  return {
    nativeIds: [
      ...eventLinks.flatMap((row) => row.deckId ?? []),
      ...other.map((row) => row.deckId),
    ],
    rowsShown: rows.filter(readableMeetingTalk),
  }
}

/** Collect visible native and external materials across every public placement of the source. */
export async function externalDocumentRelated(
  database: D1Database,
  sourceKey: string,
  meetingKeys: readonly string[],
  viewer: string | null,
  publicOrigin: string,
  source: { deckId: string; path: string } | null,
) {
  const links = source ? await listShownLinks(database, source.deckId) : []
  const nativeMeetings = links.map(({ path, kind }) => ({
    kind,
    href: path,
    address: 'https://' + path.slice((routeOf('GET /link') + '/').length),
  }))
  const keys = new Set([
    ...meetingKeys,
    ...nativeMeetings.map((meeting) => meeting.address),
  ])
  const { nativeIds, rowsShown } = await meetingMaterials(
    database,
    keys,
    viewer,
  )
  const linked = await linkedDecks(
    database,
    [...nativeIds, ...rowsShown.flatMap((row) => row.linkedDeckId ?? [])],
    viewer,
  )
  if (source) linked.delete(source.deckId)
  const related = uniqueRelatedDocuments({
    native: [...linked.values()],
    rowsShown,
    linked,
    sourceKey: source?.path ?? sourceKey,
    publicOrigin,
  })
  return { ...related, nativeMeetings }
}
