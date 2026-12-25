import type { SourcedCard, SourcedCitations } from '../citations/cards'
import type { Lang } from '../site/i18n'
import {
  maxBodyBytes,
  type ReceiveCaps,
  withinCaps,
} from '../translations/receive-caps'
import { normalizeSentence } from '../translations/sentences'
import {
  maxTitleEligibilityIds,
  maxTitleItems,
} from '../translations/title-limits'
import type { SourcedTalks } from './viewer-talks'
import { singleTranslation, viewerTextRequest } from './viewer-text-translation'

/** What holds a list on the top page: a tab's panel, or the one list there is. */
export const LIST_PANEL = ':is([role="tabpanel"], [data-list-panel])'
export const OPEN_PANEL = `:scope > ${LIST_PANEL}:not([hidden])`

export type ListTitle = Readonly<{
  handle: string
  slug: string
  title: string
}>

function fitsBody(
  items: readonly ListTitle[],
  target: Lang,
  caps: ReceiveCaps,
) {
  const body = JSON.stringify({ target, items })
  return new TextEncoder().encode(body).byteLength <= maxBodyBytes(caps)
}

function fits(items: readonly ListTitle[], target: Lang, caps: ReceiveCaps) {
  const titles = items.map((item) => item.title)
  return (
    items.length <= maxTitleItems &&
    withinCaps(titles, caps) &&
    withinCaps(titles.map(normalizeSentence), caps) &&
    fitsBody(items, target, caps)
  )
}

export type CommunityTitleTranslation = Readonly<{
  caps: ReceiveCaps
  titles: ReadonlyMap<string, ListTitle>
}>

export function viewerCardSources(
  cards: SourcedCitations,
  talks: SourcedTalks,
) {
  return [
    ...cards.cites.shown,
    ...cards.citedBy.shown,
    ...talks.sameEvent,
    ...talks.sameCommunity,
  ].map((card) => card.source)
}

function firstViewerList(cards: SourcedCitations, talks: SourcedTalks) {
  if (cards.cites.shown.length) return 'cites'
  if (cards.citedBy.shown.length) return 'cited-by'
  if (talks.sameEvent.length) return 'same-event'
  if (talks.sameCommunity.length) return 'same-community'
  return null
}

export function markViewerCards(
  cards: SourcedCitations,
  talks: SourcedTalks,
  translation: CommunityTitleTranslation | undefined,
  hold: boolean,
) {
  const mark = ({ source, ...card }: SourcedCard) => {
    const title = translation?.titles.get(source.deploymentId)
    return { ...card, translation: title && { ...title, hold } }
  }
  return {
    notice:
      hold && translation?.titles.size ? firstViewerList(cards, talks) : null,
    citations: {
      cites: { ...cards.cites, shown: cards.cites.shown.map(mark) },
      citedBy: { ...cards.citedBy, shown: cards.citedBy.shown.map(mark) },
    },
    talks: {
      event: talks.event,
      sameEvent: talks.sameEvent.map(mark),
      sameCommunity: talks.sameCommunity.map(mark),
    },
  }
}

type TitleCard = Readonly<{
  deploymentId: string | null
  handle: string
  slug: string
  title: string | null
}>

export function listTitleRequest(
  deck: TitleCard & { allowed?: boolean },
  target: Lang,
  caps: ReceiveCaps | null,
): ListTitle | null {
  if (!caps || deck.allowed === false || deck.deploymentId === null) return null
  return listTitleText(deck, target, caps)
}

export function listTitleText(
  deck: Pick<TitleCard, 'handle' | 'slug' | 'title'>,
  target: Lang,
  caps: ReceiveCaps,
): ListTitle | null {
  const request = viewerTextRequest(deck.title, target, caps)
  if (!request) return null
  const item = { handle: deck.handle, slug: deck.slug, title: request[0] }
  return fitsBody([item], target, caps) ? item : null
}

export function timelineCandidateIds(
  cards: readonly TitleCard[],
  caps: ReceiveCaps | undefined,
  target: Lang | 'json',
) {
  if (!caps) return
  return target === 'json'
    ? timelineTitleIds(cards, caps)
    : [...communityTitleCandidates(cards, target, caps).keys()]
}

/** The shared timeline JSON has no reader language. Both target codes use two bytes. */
export function timelineTitleIds(
  cards: readonly TitleCard[],
  caps: ReceiveCaps,
) {
  const ids = new Set<string>()
  for (const { deploymentId, handle, slug, title } of cards) {
    if (deploymentId === null || !title?.trim()) continue
    if (!fits([{ handle, slug, title }], 'ja', caps)) continue
    ids.add(deploymentId)
    if (ids.size === maxTitleEligibilityIds) break
  }
  return [...ids]
}

export function communityTitleCandidates(
  cards: readonly TitleCard[],
  target: Lang,
  caps: ReceiveCaps,
) {
  const candidates = new Map<string, ListTitle>()
  for (const card of cards) {
    const item = listTitleRequest(card, target, caps)
    if (!item || card.deploymentId === null) continue
    candidates.set(card.deploymentId, item)
    if (candidates.size === maxTitleEligibilityIds) break
  }
  return candidates
}

export function allowedCommunityTitles(
  candidates: ReadonlyMap<string, ListTitle>,
  eligibility: ReadonlyMap<string, boolean>,
  caps: ReceiveCaps,
): CommunityTitleTranslation | undefined {
  const titles = new Map<string, ListTitle>()
  for (const [id, item] of candidates) {
    if (eligibility.get(id) === true) titles.set(id, item)
  }
  if (titles.size) return { caps, titles }
}

export function listTitleBatches(
  nearby: readonly { item: ListTitle; distance: number }[],
  target: Lang,
  caps: ReceiveCaps,
): ListTitle[][] {
  const batches: ListTitle[][] = []
  for (const { item } of [...nearby].sort((a, b) => a.distance - b.distance)) {
    const last = batches.at(-1)
    if (last && fits([...last, item], target, caps)) last.push(item)
    else if (fits([item], target, caps)) batches.push([item])
  }
  return batches
}

function translatedTitle(result: unknown) {
  if (
    !result ||
    typeof result !== 'object' ||
    !('translated' in result) ||
    result.translated !== true ||
    !('texts' in result) ||
    !Array.isArray(result.texts) ||
    typeof result.texts[0] !== 'string'
  )
    return null
  return singleTranslation(result.texts)
}

export function listTitleResponse(items: readonly ListTitle[], body: unknown) {
  const results =
    body && typeof body === 'object' && 'results' in body ? body.results : null
  if (!Array.isArray(results) || results.length !== items.length)
    return items.map((item) => item.title)
  return items.map((item, i) => translatedTitle(results[i]) ?? item.title)
}
