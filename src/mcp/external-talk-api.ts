import { routeOf } from '@/zero/shared'
import {
  parsePlayerUrl,
  speakerDeckPlayer,
} from '../communities/external-player'
import {
  externalHttpUrl,
  externalMeetingUrl,
  externalTalkTitle,
} from '../communities/external-talk-input'
import {
  addExternalTalk,
  listManagedMeetingTalks,
  removeVisibleMeetingTalk,
  updateMeetingTalk,
  updateMeetingTalkUrl,
  type ManagedTalk,
  type MeetingTalkEdit,
  type MeetingTalk,
} from '../communities/external-talk-store'
import {
  gatheringDestinations,
  readLinkPage,
} from '../links/link-page-resolution-store'
import { refusalResult, toolResult, type ToolResult } from './tools'

type ToolContext = Readonly<{ env: Env; ownerUserId: string }>

const reasons = {
  not_community_admin:
    'Only administrators and moderators of this community can manage its external slides.',
  meetingUrl: 'Enter a gathering URL that matches a link for this community.',
  slideUrl: 'Enter an HTTP or HTTPS slide URL without a username or password.',
  title: 'Enter a title of 1 to 100 characters.',
  presenter: 'Use up to 50 characters for the presenter.',
  announcementUrl:
    'Enter an HTTP or HTTPS URL for the presenter’s post without a username or password.',
  duplicate: 'This gathering already has that slide URL.',
  full: 'This gathering already has 100 external slides.',
  unavailable: 'The slide is no longer public.',
}

type DestinationArgs = {
  communityId?: number
  meetingUrl?: string
  gatheringUrl?: string
}
type ChosenDestination = {
  communityId: number
  meetingUrl: string
  fromGathered?: string
}
type Refusal = { reply: ToolResult }
type ReaderDestination = ChosenDestination & {
  pageMeetingUrl: string
  talks: MeetingTalk[]
}

function chooseDestination(
  choices: Awaited<ReturnType<typeof gatheringDestinations>>,
  communityId: number | undefined,
): ChosenDestination | Refusal {
  if (communityId === undefined && choices.length > 1)
    return {
      reply: {
        ...toolResult({
          error: 'choose_community',
          communities: choices.map(({ id, name, handle }) => ({
            id,
            name,
            handle,
          })),
          message:
            'Ask the author which community to use by name (show @handle for matching names), then retry with its communityId.',
        }),
        isError: true,
      },
    }
  const choice =
    communityId === undefined
      ? choices[0]
      : choices.find(({ id }) => id === communityId)
  return choice
    ? {
        communityId: choice.id,
        meetingUrl: choice.meetingUrl,
        fromGathered: choice.fromGathered ? choice.meetingUrl : undefined,
      }
    : {
        reply: refusalResult(
          'not_community_admin',
          'There is no matching community where you can manage external slides for this gathering.',
        ),
      }
}

async function pageDestination(
  { env, ownerUserId }: ToolContext,
  gatheringUrl: string,
  communityId: number | undefined,
): Promise<ReaderDestination | Refusal> {
  const url = URL.parse(gatheringUrl)
  if (
    !url ||
    url.origin !== new URL(env.PUBLIC_ORIGIN).origin ||
    url.username ||
    url.password ||
    !url.pathname.startsWith(routeOf('GET /link') + '/')
  )
    return { reply: invalidPage() }
  let rest =
    url.pathname.slice((routeOf('GET /link') + '/').length) + url.search
  // A noncanonical address can redirect to its canonical key and then a Luma alias.
  for (let hop = 0; hop <= 2; hop++) {
    const page = await readLinkPage(env.DB, rest, async () => ownerUserId)
    if (page.kind === 'moved') {
      rest = page.rest
      continue
    }
    if (page.kind === 'refused') return { reply: invalidPage() }
    if (page.kind === 'missing') break
    const choices = await gatheringDestinations(
      env.DB,
      ownerUserId,
      page.read,
      page.external,
    )
    const choice = chooseDestination(choices, communityId)
    if ('reply' in choice) return choice
    return {
      ...choice,
      pageMeetingUrl: 'https://' + rest,
      talks: page.external.filter(
        (talk) => talk.communityId === choice.communityId,
      ),
    }
  }
  return {
    reply: refusalResult(
      'gathering_not_found',
      'There is no public gathering at this URL.',
    ),
  }
}

const invalidPage = () =>
  refusalResult(
    'invalid_gathering_url',
    'Provide a public gathering page URL on this service under /link/.',
  )

async function destinationOf(
  session: ToolContext,
  args: DestinationArgs,
): Promise<ChosenDestination | ReaderDestination | Refusal> {
  if (
    args.gatheringUrl === undefined &&
    args.communityId !== undefined &&
    args.meetingUrl !== undefined
  )
    return { communityId: args.communityId, meetingUrl: args.meetingUrl }
  if (args.gatheringUrl === undefined || args.meetingUrl !== undefined)
    return {
      reply: refusalResult(
        'invalid_destination',
        'Provide gatheringUrl, or both communityId and meetingUrl.',
      ),
    }
  return pageDestination(session, args.gatheringUrl, args.communityId)
}

export async function addTalk(
  session: ToolContext,
  args: DestinationArgs & {
    slideUrl: string
    title: string
    presenter?: string
    announcementUrl?: string
    playerUrl?: string
  },
) {
  const destination = await destinationOf(session, args)
  if ('reply' in destination) return destination.reply
  const player =
    args.playerUrl === undefined ? null : parsePlayerUrl(args.playerUrl)
  if (player && !player.ok)
    return refusalResult(
      player.reason,
      'Use a Speaker Deck or Docswell HTTPS player URL without a query or fragment.',
    )
  const result = await addExternalTalk(session.env.DB, {
    communityId: destination.communityId,
    meetingUrl: destination.meetingUrl,
    fromGathered: destination.fromGathered,
    url: args.slideUrl,
    title: args.title,
    presenter: args.presenter ?? '',
    presenterPostUrl: args.announcementUrl,
    playerUrl: player?.url ?? null,
    addedBy: session.ownerUserId,
    now: Math.floor(Date.now() / 1000),
  })
  if (result.kind === 'duplicate' && args.gatheringUrl !== undefined)
    return toolResult({ alreadyListed: true })
  if (result.kind === 'added') return toolResult({ listingId: result.id })
  switch (result.kind) {
    case 'forbidden':
      return refusalResult('not_community_admin', reasons.not_community_admin)
    case 'url':
      return refusalResult('slideUrl', reasons.slideUrl)
    case 'presenterPostUrl':
      return refusalResult('announcementUrl', reasons.announcementUrl)
    default:
      return refusalResult(result.kind, reasons[result.kind])
  }
}

type ListingRow = Pick<
  MeetingTalk,
  'id' | 'url' | 'title' | 'presenter' | 'presenterPostUrl' | 'playerUrl'
>

function listingResult(communityId: number, rows: ListingRow[]) {
  return toolResult({
    communityId,
    talks: rows.map(
      ({ id, url, title, presenter, presenterPostUrl, playerUrl }) => ({
        listingId: id,
        slideUrl: url,
        title,
        presenter,
        announcementUrl: presenterPostUrl,
        playerUrl,
      }),
    ),
  })
}

export async function listTalks(session: ToolContext, args: DestinationArgs) {
  const dest = await destinationOf(session, args)
  if ('reply' in dest) return dest.reply
  if ('talks' in dest) return listingResult(dest.communityId, dest.talks)
  const url = externalMeetingUrl(dest.meetingUrl)
  if (!url) return refusalResult('meetingUrl', reasons.meetingUrl)
  return listingResult(
    dest.communityId,
    await listManagedMeetingTalks(
      session.env.DB,
      dest.communityId,
      session.ownerUserId,
      url,
    ),
  )
}

const unknownTalk = () =>
  refusalResult(
    'unknown_external_talk',
    'The community has no visible external slide with that ID in this gathering. Call get with object external_talk_listing to see its rows.',
  )

type ListedTalk = {
  gatheringUrl: string
  communityId?: number
  listingId: number
}

async function listedTarget(
  session: ToolContext,
  args: ListedTalk,
): Promise<{ target: ManagedTalk; pageMeetingUrl: string } | Refusal> {
  const dest = await pageDestination(
    session,
    args.gatheringUrl,
    args.communityId,
  )
  if ('reply' in dest) return dest
  if (!dest.talks.some((talk) => talk.id === args.listingId))
    return { reply: unknownTalk() }
  return {
    target: {
      communityId: dest.communityId,
      talkId: args.listingId,
      userId: session.ownerUserId,
    },
    pageMeetingUrl: dest.pageMeetingUrl,
  }
}

type ListingChanges = {
  title?: string
  announcementUrl?: string | null
  slideUrl?: string
  playerUrl?: string
}

function listingMetadata(changes: ListingChanges): MeetingTalkEdit | Refusal {
  const title =
    changes.title === undefined ? undefined : externalTalkTitle(changes.title)
  if (title === null) return { reply: refusalResult('title', reasons.title) }
  const announcement = changes.announcementUrl
  const presenterPostUrl =
    typeof announcement === 'string'
      ? externalHttpUrl(announcement)
      : announcement
  if (typeof announcement === 'string' && !presenterPostUrl)
    return {
      reply: refusalResult('announcementUrl', reasons.announcementUrl),
    }
  return { title, presenterPostUrl }
}

async function correctListedSource(
  session: ToolContext,
  dest: { target: ManagedTalk; pageMeetingUrl: string },
  args: { expectedSlideUrl?: string; changes: ListingChanges },
  metadata: MeetingTalkEdit,
) {
  const { expectedSlideUrl, changes } = args
  const url = changes.slideUrl && externalHttpUrl(changes.slideUrl)
  if (!url || !expectedSlideUrl || !externalHttpUrl(expectedSlideUrl))
    return refusalResult('slideUrl', reasons.slideUrl)
  const player =
    changes.playerUrl === undefined
      ? null
      : speakerDeckPlayer(url, changes.playerUrl)
  if (changes.playerUrl !== undefined && !player)
    return refusalResult(
      'unsupported_player_url',
      'Only provide a verified Speaker Deck player URL for a Speaker Deck slide.',
    )
  const result = await updateMeetingTalkUrl(
    session.env.DB,
    dest.target,
    dest.pageMeetingUrl,
    expectedSlideUrl,
    url,
    player,
    metadata,
  )
  switch (result) {
    case 'updated':
      return toolResult({ updated: true })
    case 'notFound':
      return unknownTalk()
    case 'duplicate':
      return refusalResult('duplicate', reasons.duplicate)
    case 'stale':
      return refusalResult(
        'stale_external_talk',
        'The slide URL changed. Call get with object external_talk_listing again and confirm the intended correction.',
      )
  }
}

export async function updateTalk(
  session: ToolContext,
  args: ListedTalk & { expectedSlideUrl?: string; changes: ListingChanges },
) {
  const dest = await listedTarget(session, args)
  if ('reply' in dest) return dest.reply
  const metadata = listingMetadata(args.changes)
  if ('reply' in metadata) return metadata.reply
  if (args.changes.slideUrl !== undefined)
    return correctListedSource(session, dest, args, metadata)
  const updated = await updateMeetingTalk(
    session.env.DB,
    dest.target,
    dest.pageMeetingUrl,
    metadata,
  )
  return updated ? toolResult({ updated: true }) : unknownTalk()
}

export async function removeTalk(
  session: ToolContext,
  args: ListedTalk | { communityId: number; listingId: number },
) {
  const dest =
    'gatheringUrl' in args
      ? await listedTarget(session, args)
      : {
          target: {
            communityId: args.communityId,
            talkId: args.listingId,
            userId: session.ownerUserId,
          },
          pageMeetingUrl: undefined,
        }
  if ('reply' in dest) return dest.reply
  const removed = await removeVisibleMeetingTalk(
    session.env.DB,
    dest.target,
    dest.pageMeetingUrl,
  )
  return removed ? toolResult({ removed: true }) : unknownTalk()
}
