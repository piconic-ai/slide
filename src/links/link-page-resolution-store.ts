import { listManagedCommunities } from '../communities/admin-store'
import { externalTalkDestinations } from '../communities/external-meeting-store'
import {
  listMeetingTalks,
  type MeetingTalk,
} from '../communities/external-talk-store'
import { linkTargetOf, parseLinkPath, type LinkTarget } from './link-address'
import {
  findAliasedKey,
  readEventPageOf,
  readGatheredPage,
  type LinkPage,
} from './link-page-store'

type Page = Readonly<
  | { kind: 'refused' }
  | { kind: 'moved'; rest: string }
  | { kind: 'missing'; target: LinkTarget }
  | {
      kind: 'shown'
      target: LinkTarget
      read: LinkPage
      external: MeetingTalk[]
    }
>

async function eventPage(
  db: D1Database,
  sent: string,
  target: LinkTarget,
  viewer: string | null,
  external: MeetingTalk[],
): Promise<Page | null> {
  const read = await readEventPageOf(db, target, viewer, external[0])
  if (!read) return null
  const rest = target.eventRest ?? target.rest
  return sent === rest
    ? { kind: 'shown', target: { ...target, rest }, read, external }
    : { kind: 'moved', rest }
}

/** Written event addresses take precedence over gathering normalization. */
export async function readLinkPage(
  db: D1Database,
  sent: string,
  viewer: string | null,
): Promise<Page> {
  const address = parseLinkPath(sent)
  if (address.kind === 'refused') return address
  const target = linkTargetOf(address.url)
  const external = await listMeetingTalks(db, address.url)
  if (!target.eventShaped) {
    const written = await eventPage(db, sent, target, viewer, external)
    if (written) return written
  }
  if (sent !== target.rest) return { kind: 'moved', rest: target.rest }
  if (target.eventShaped) {
    const named = target.eventKey && (await findAliasedKey(db, target.eventKey))
    if (named) return { kind: 'moved', rest: linkTargetOf(named).rest }
    const event = await eventPage(db, sent, target, viewer, external)
    if (event) return event
  }
  const read = await readGatheredPage(db, target, viewer, external[0])
  return read
    ? { kind: 'shown', target, read, external }
    : { kind: 'missing', target }
}

export async function gatheringDestinations(
  db: D1Database,
  viewer: string,
  read: LinkPage,
  external: readonly MeetingTalk[],
) {
  if (!read.community && !external.length) return []
  // The oldest outgoing link on a gathered page can point to a separate event.
  const meetingUrl = read.event.id === null ? read.event.url : read.source
  const [direct, managed] = await Promise.all([
    externalTalkDestinations(db, viewer, meetingUrl),
    external.length ? listManagedCommunities(db, viewer) : [],
  ])
  const choices = new Map(
    direct.map((community) => [
      community.id,
      { ...community, meetingUrl, fromGathered: false },
    ]),
  )
  for (const { id, name, handle } of managed) {
    if (choices.has(id)) continue
    const first = external.find((talk) => talk.communityId === id)
    if (!first) continue
    const written = linkTargetOf(first.meetingUrl)
    choices.set(id, {
      id,
      name,
      handle,
      meetingUrl: first.meetingUrl,
      fromGathered: !written.eventShaped && written.eventKey !== first.key,
    })
  }
  return [...choices.values()].sort((a, b) => a.id - b.id)
}
