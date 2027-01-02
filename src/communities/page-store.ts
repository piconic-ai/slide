import { and, asc, eq, sql } from 'drizzle-orm'
import { authorFaceFields } from '../profile/author-face-store'
import { authorAvatarUrl, authorFaceColumns } from '../profile/face'
import { drizzle } from 'drizzle-orm/d1'
import { z } from 'zod'
import {
  accounts,
  profiles,
  profilePictures,
  communities,
  communityAdmins,
  decks,
  deployments,
  events,
  handles,
  relatedLinkEvents,
  relatedLinks,
} from '../db/schema'
import { firstEventId } from '../events/first-event-store'
import { chosenColoursSchema } from '../decks/chosen-colours'
import { deckSlugSchema } from '../decks/deck-id'
import { linkTargetOf } from '../links/link-address'
import { readMeetingHeadings } from './meeting-headings-store'
import { communityExternalTalks } from './external-community-store'
import { notBlockedBy } from '../blocks/store'
import { notMutedBy } from '../mutes/store'
import { notHidden } from '../publication/takedown-store'
import { handleSchema } from '../share/handle'
import { storedSites } from './community-input'
import type { Community, CommunityLink, CommunityTalk } from './community'
import { linkInCommunity, listCommunityLinks } from './store'

const communityRow = z.object({
  id: z.number().int().positive(),
  handle: handleSchema,
  name: z.string(),
  description: z.string(),
  sites: z.string(),
  logoAt: z.number().int().nullable(),
  coverAt: z.number().int().nullable(),
})

/**
 * A community with its handle and links, or null when there is none (or
 * it holds no handle, which a community being deleted may not).
 */
export async function findCommunity(
  database: D1Database,
  communityId: number,
): Promise<Community | null> {
  const [row, links] = await Promise.all([
    drizzle(database)
      .select({
        id: communities.id,
        handle: handles.handle,
        name: communities.name,
        description: communities.description,
        sites: communities.sites,
        logoAt: communities.logo_at,
        coverAt: communities.cover_at,
      })
      .from(communities)
      .innerJoin(
        handles,
        and(
          eq(handles.owner_kind, 'community'),
          eq(handles.owner_id, sql`CAST(${communities.id} AS TEXT)`),
        ),
      )
      .where(eq(communities.id, communityId))
      .get(),
    listCommunityLinks(database, communityId),
  ])
  if (!row) return null
  const parsed = communityRow.parse(row)
  return { ...parsed, sites: storedSites(parsed.sites), links }
}

/** Whether the person runs the community. */
export async function isCommunityAdmin(
  database: D1Database,
  communityId: number,
  userId: string,
): Promise<boolean> {
  const row = await drizzle(database)
    .select({ userId: communityAdmins.user_id })
    .from(communityAdmins)
    .where(
      and(
        eq(communityAdmins.community_id, communityId),
        eq(communityAdmins.user_id, userId),
      ),
    )
    .get()
  return row !== undefined
}

// When a deck was first published; a deck published before the column was
// added has the time its public version became ready.
const publishedAt = sql<number>`coalesce(${decks.first_published_at}, ${deployments.ready_at})`

const slideColumns = {
  visible: z.boolean(),
  deckId: z.string(),
  handle: handleSchema,
  slug: deckSlugSchema,
  title: z.string().nullable(),
  publishedAt: z.number().int(),
  linkHost: z.string().nullable(),
  deploymentId: z.string(),
  coverPath: z.string().nullable(),
  avatarUrl: authorFaceColumns.transform(authorAvatarUrl),
  authorName: z.string().nullable(),
  firstEventId: z.number().int().nullable(),
  colours: chosenColoursSchema,
}
/**
 * A slide of the community under one of its links in it: an event, or a
 * link of another kind with the key it is gathered by.
 */
const talkRow = z.union([
  z.object({
    eventId: z.number().int(),
    eventKey: z.string(),
    ...slideColumns,
  }),
  z.object({
    eventId: z.null(),
    gatherKey: z.string().nullable(),
    ...slideColumns,
  }),
])
type TalkRow = z.infer<typeof talkRow>

/**
 * The community's public slides, in one query (the page's cost counts
 * them): each once per link of its own in the community, of any kind
 * (F30-AC65, F30-AC68), with the event of a link kept as one and the key of
 * any other. Newest first: the decks readers may open from a list, as on
 * the top page (a ready public version, not taken down, by an author with a
 * handle), with visibility for the current viewer (F30-AC38).
 */
async function listTalkRows(
  database: D1Database,
  communityId: number,
  viewer: string | null,
): Promise<readonly TalkRow[]> {
  const rows = await drizzle(database)
    .selectDistinct({
      visible: (
        and(notMutedBy(viewer), notBlockedBy(viewer)) ?? sql`1`
      ).mapWith(Boolean),
      eventId: events.id,
      eventKey: events.key,
      gatherKey: relatedLinks.gather_key,
      linkHost: relatedLinks.link_host,
      deckId: decks.id,
      handle: accounts.handle,
      slug: decks.slug,
      title: deployments.title,
      publishedAt: publishedAt.as('published_at'),
      deploymentId: deployments.id,
      coverPath: deployments.cover_path,
      avatarUrl: authorFaceFields,
      authorName: profiles.name,
      firstEventId,
      colours: decks.colours,
    })
    .from(decks)
    .innerJoin(accounts, eq(accounts.user_id, decks.owner_user_id))
    .leftJoin(profiles, eq(profiles.user_id, accounts.user_id))
    .leftJoin(profilePictures, eq(profilePictures.user_id, accounts.user_id))
    .innerJoin(
      deployments,
      and(
        eq(deployments.id, decks.public_deployment_id),
        eq(deployments.deck_id, decks.id),
        eq(deployments.state, 'ready'),
      ),
    )
    // The deck's links in the community: a slide is in it by any of them.
    .innerJoin(
      relatedLinks,
      and(
        eq(relatedLinks.deck_id, decks.id),
        linkInCommunity(communityId, relatedLinks.id),
      ),
    )
    // The event of a link kept as one; none leaves its columns null.
    .leftJoin(relatedLinkEvents, eq(relatedLinkEvents.link_id, relatedLinks.id))
    .leftJoin(events, eq(events.id, relatedLinkEvents.event_id))
    .where(notHidden)
    .orderBy(
      sql`published_at DESC`,
      asc(decks.slug),
      asc(events.id),
      asc(relatedLinks.link_host),
    )
    .all()
  return talkRow.array().parse(rows)
}

const talkOf = (row: TalkRow): CommunityTalk => ({
  deckId: row.deckId,
  handle: row.handle,
  slug: row.slug,
  title: row.title,
  publishedAt: row.publishedAt,
  deploymentId: row.deploymentId,
  coverPath: row.coverPath,
  avatarUrl: row.avatarUrl,
  authorName: row.authorName,
  firstEventId: row.firstEventId,
  colours: row.colours,
})

type Meeting = {
  externalTalks: Awaited<ReturnType<typeof communityExternalTalks>>
  talks: Map<string, CommunityTalk>
  firstAt: number
  firstLinkHost: string | null
}

function meetingAt(
  meetings: Map<string, Meeting>,
  key: string,
  at: number,
  firstLinkHost: string | null = null,
) {
  const page = new URL(key).href
  const existing = meetings.get(page)
  if (existing) {
    existing.firstAt = Math.min(existing.firstAt, at)
    return existing
  }
  const meeting: Meeting = {
    talks: new Map(),
    externalTalks: [],
    firstAt: at,
    firstLinkHost,
  }
  meetings.set(page, meeting)
  return meeting
}

/**
 * Community gatherings, sorted by their first published slide or external
 * addition (F30-AC75), and the public slides once each (F30-AC21). At the same
 * time the newer event comes first, then the other links by their address,
 * so the order never depends on how the rows came.
 */
export async function readCommunityTalks(
  database: D1Database,
  communityId: number,
  viewer: string | null,
): Promise<
  Readonly<{
    links: readonly CommunityLink[]
    slides: readonly CommunityTalk[]
  }>
> {
  const publicRows = await listTalkRows(database, communityId, viewer)
  const meetings = new Map<string, Meeting>()
  const hostedKeys = new Set<string>()
  const slides = new Map<string, CommunityTalk>()
  for (const row of publicRows) {
    if (row.visible) slides.set(row.deckId, talkOf(row))
    const key = row.eventId === null ? row.gatherKey : row.eventKey
    if (!key) continue
    hostedKeys.add(key)
    if (row.eventId === null && linkTargetOf(key).gatherKey !== key) continue
    const meeting = meetingAt(meetings, key, row.publishedAt, row.linkHost)
    if (row.visible) meeting.talks.set(row.deckId, talkOf(row))
  }
  // Public links establish membership even when the reader muted their author.
  const external = await communityExternalTalks(
    database,
    communityId,
    [...hostedKeys],
    viewer,
  )
  for (const talk of external)
    meetingAt(meetings, talk.key, talk.createdAt).externalTalks.push(talk)
  const listed = [...meetings].filter(
    ([, meeting]) => meeting.talks.size > 0 || meeting.externalTalks.length > 0,
  )
  const headings = await readMeetingHeadings(
    database,
    listed.map(([page, meeting]) => ({
      page,
      firstExternalKey: meeting.externalTalks[0]?.key,
    })),
  )
  const links = listed.map(([page, meeting]) => ({
    ...headings.get(page)!.heading,
    ...meeting,
    talks: [...meeting.talks.values()],
  }))
  links.sort(
    (a, b) =>
      b.firstAt - a.firstAt ||
      (b.eventId ?? 0) - (a.eventId ?? 0) ||
      (a.url < b.url ? -1 : 1),
  )
  return { links, slides: [...slides.values()] }
}
