import { parsePlayerUrl } from '../communities/external-player'
import {
  externalMeetingUrl,
  type ExternalTalkFields,
} from '../communities/external-talk-input'
import {
  addExternalTalk,
  listManagedMeetingTalks,
  removeVisibleMeetingTalk,
} from '../communities/external-talk-store'
import { refusalResult, toolResult } from './tools'

type ToolContext = Readonly<{ env: Env; ownerUserId: string }>

const reasons = {
  forbidden: 'You are not an administrator of this community.',
  meetingUrl: 'Enter a gathering URL that matches a link for this community.',
  url: 'Enter an HTTP or HTTPS slide URL without a username or password.',
  title: 'Enter a title of 1 to 100 characters.',
  presenter: 'Use up to 50 characters for the presenter.',
  duplicate: 'This gathering already has that slide URL.',
  full: 'This gathering already has 100 external slides.',
}

export async function addTalk(
  { env, ownerUserId }: ToolContext,
  args: Omit<ExternalTalkFields, 'presenter'> & {
    communityId: number
    presenter?: string
    playerUrl?: string
  },
) {
  const player =
    args.playerUrl === undefined ? null : parsePlayerUrl(args.playerUrl)
  if (player && !player.ok)
    return refusalResult(
      player.reason,
      'Use a Speaker Deck or Docswell HTTPS player URL without a query or fragment.',
    )
  const result = await addExternalTalk(env.DB, {
    ...args,
    presenter: args.presenter ?? '',
    playerUrl: player?.url ?? null,
    addedBy: ownerUserId,
    now: Math.floor(Date.now() / 1000),
  })
  return result.kind === 'added'
    ? toolResult({ id: result.id })
    : refusalResult(
        result.kind === 'forbidden' ? 'not_community_admin' : result.kind,
        reasons[result.kind],
      )
}

export async function listTalks(
  { env, ownerUserId }: ToolContext,
  args: { communityId: number; meetingUrl: string },
) {
  const url = externalMeetingUrl(args.meetingUrl)
  if (!url) return refusalResult('meetingUrl', reasons.meetingUrl)
  const talks = await listManagedMeetingTalks(
    env.DB,
    args.communityId,
    ownerUserId,
    url,
  )
  return toolResult({ talks })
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
