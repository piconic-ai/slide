import type { Lang } from '../site/i18n'
import {
  maxBodyBytes,
  type ReceiveCaps,
  withinCaps,
} from '../translations/receive-caps'
import { normalizeSentence } from '../translations/sentences'
import { maxTitleItems } from '../translations/title-limits'
import { singleTranslation, viewerTextRequest } from './viewer-text-translation'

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

export function listTitleRequest(
  deck: Readonly<{
    allowed?: boolean
    deploymentId: string | null
    handle: string
    slug: string
    title: string | null
  }>,
  target: Lang,
  caps: ReceiveCaps | null,
): ListTitle | null {
  if (!caps || deck.allowed === false || deck.deploymentId === null) return null
  const request = viewerTextRequest(deck.title, target, caps)
  if (!request) return null
  const item = { handle: deck.handle, slug: deck.slug, title: request[0] }
  return fitsBody([item], target, caps) ? item : null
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
