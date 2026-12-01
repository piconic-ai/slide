import {
  parsePlayerUrl,
  speakerDeckPlayer,
} from '../communities/external-player'
import {
  externalHttpUrl,
  externalMeetingUrl,
  externalTalkTitle,
  type ExternalTalkFields,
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
  forbidden: 'You are not an administrator of this community.',
  meetingUrl: 'Enter a gathering URL that matches a link for this community.',
  url: 'Enter an HTTP or HTTPS slide URL without a username or password.',
  title: 'Enter a title of 1 to 100 characters.',
  presenter: 'Use up to 50 characters for the presenter.',
  presenterPostUrl:
    'Enter an HTTP or HTTPS URL for the presenter’s post without a username or password.',
  duplicate: 'This gathering already has that slide URL.',
  full: 'This gathering already has 100 external slides.',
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
          'There is no matching community you administer for this gathering.',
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
    !url.pathname.startsWith('/link/')
  )
    return { reply: invalidPage() }
  let rest = url.pathname.slice('/link/'.length) + url.search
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
  args: Pick<ExternalTalkFields, 'url' | 'title'> &
    DestinationArgs & {
      presenter?: string
      presenterPostUrl?: string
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
    url: args.url,
    title: args.title,
    presenter: args.presenter ?? '',
    presenterPostUrl: args.presenterPostUrl,
    playerUrl: player?.url ?? null,
    addedBy: session.ownerUserId,
    now: Math.floor(Date.now() / 1000),
  })
  if (result.kind === 'duplicate' && args.gatheringUrl !== undefined)
    return toolResult({ alreadyListed: true })
  return result.kind === 'added'
    ? toolResult({ id: result.id })
    : refusalResult(
        result.kind === 'forbidden' ? 'not_community_admin' : result.kind,
        reasons[result.kind],
      )
}

export async function listTalks(session: ToolContext, args: DestinationArgs) {
  const dest = await destinationOf(session, args)
  if ('reply' in dest) return dest.reply
  if ('talks' in dest) {
    const talks = dest.talks.map(
      ({ id, url, title, presenter, presenterPostUrl, playerUrl }) => ({
        id,
        url,
        title,
        presenter,
        presenterPostUrl,
        playerUrl,
      }),
    )
    return toolResult({ talks })
  }
  const url = externalMeetingUrl(dest.meetingUrl)
  if (!url) return refusalResult('meetingUrl', reasons.meetingUrl)
  const talks = await listManagedMeetingTalks(
    session.env.DB,
    dest.communityId,
    session.ownerUserId,
    url,
  )
  return toolResult({ talks })
}

const unknownTalk = () =>
  refusalResult(
    'unknown_external_talk',
    'The community has no visible external slide with that ID in this gathering. Call list_external_talks to see its rows.',
  )

type ListedTalk = { gatheringUrl: string; communityId?: number; talkId: number }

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
  if (!dest.talks.some((talk) => talk.id === args.talkId))
    return { reply: unknownTalk() }
  return {
    target: {
      communityId: dest.communityId,
      talkId: args.talkId,
      userId: session.ownerUserId,
    },
    pageMeetingUrl: dest.pageMeetingUrl,
  }
}

async function editTalk(
  session: ToolContext,
  args: ListedTalk,
  edit: MeetingTalkEdit | Refusal,
) {
  const dest = await listedTarget(session, args)
  if ('reply' in dest) return dest.reply
  if ('reply' in edit) return edit.reply
  const updated = await updateMeetingTalk(
    session.env.DB,
    dest.target,
    dest.pageMeetingUrl,
    edit,
  )
  return updated ? toolResult({ updated: true }) : unknownTalk()
}

export async function updateTalkUrl(
  session: ToolContext,
  args: ListedTalk & { currentUrl: string; url: string; playerUrl?: string },
) {
  const dest = await listedTarget(session, args)
  if ('reply' in dest) return dest.reply
  const url = externalHttpUrl(args.url)
  if (!url || !externalHttpUrl(args.currentUrl))
    return refusalResult('url', reasons.url)
  const player =
    args.playerUrl === undefined ? null : speakerDeckPlayer(url, args.playerUrl)
  if (args.playerUrl !== undefined && !player)
    return refusalResult(
      'unsupported_player_url',
      'Only provide a verified Speaker Deck player URL for a Speaker Deck slide.',
    )
  const result = await updateMeetingTalkUrl(
    session.env.DB,
    dest.target,
    dest.pageMeetingUrl,
    args.currentUrl,
    url,
    player,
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
        'The slide URL has changed. Call list_external_talks again and confirm the intended correction.',
      )
  }
}

export function updateTalkTitle(
  session: ToolContext,
  args: ListedTalk & { title: string },
) {
  const title = externalTalkTitle(args.title)
  return editTalk(
    session,
    args,
    title ? { title } : { reply: refusalResult('title', reasons.title) },
  )
}

export function updatePresenterPostUrl(
  session: ToolContext,
  args: ListedTalk & { presenterPostUrl: string | null },
) {
  const url = args.presenterPostUrl
  if (url === null) return editTalk(session, args, { presenter_post_url: null })
  const checked = externalHttpUrl(url)
  return editTalk(
    session,
    args,
    checked
      ? { presenter_post_url: checked }
      : { reply: refusalResult('presenterPostUrl', reasons.presenterPostUrl) },
  )
}

export async function removeTalk(
  { env, ownerUserId }: ToolContext,
  args: { communityId: number; talkId: number },
) {
  const target = { ...args, userId: ownerUserId }
  const removed = await removeVisibleMeetingTalk(env.DB, target)
  return removed
    ? toolResult({ removed: true })
    : refusalResult(
        'unknown_external_talk',
        'The community has no visible external slide with that ID. Call list_external_talks to see its rows.',
      )
}
