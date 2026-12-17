import { TEXT_MESSAGE, TRANSLATED_MESSAGE } from '../pages/translation'
import type { Lang } from '../site/i18n'
import { type ReceiveCaps, withinCaps } from '../translations/receive-caps'
import { normalizeSentences } from '../translations/sentences'
import { worthAsking } from '../translations/source-language'
import { MAX_PAGE } from './path'

/** How many pages after the one on screen are translated ahead (F50-AC60). */
export const PREFETCH_PAGES = 2

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isPage(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= MAX_PAGE
  )
}

/**
 * The page on screen and the number of pages that can be read ahead, from a
 * `slide:page` message. That is the total, or else the `readable` count of a
 * slide that cannot report a total but can hand over the text of its other
 * pages (peitho). Neither is null.
 */
export function pageAndTotal(
  data: unknown,
): Readonly<{ page: number; total: number | null }> | null {
  if (!isRecord(data) || data.type !== 'slide:page' || !isPage(data.page))
    return null
  const page = data.page
  const { total, readable } = data
  const counted = [total, readable].find(
    (count) => isPage(count) && count >= page,
  )
  return { page, total: isPage(counted) ? counted : null }
}

/**
 * The pages to translate ahead of the one on screen, nearest first. Without
 * a total there is no way to tell where the slides end, so there are none
 * (F50-AC65).
 */
export function pagesToPrefetch(
  page: number,
  total: number | null,
  depth: number = PREFETCH_PAGES,
): readonly number[] {
  if (total === null) return []
  const pages: number[] = []
  for (let next = page + 1; next <= Math.min(total, page + depth); next++)
    pages.push(next)
  return pages
}

type Question = Readonly<{ id: string; page: number }>

/** Keep the original slots so a bad first ID cannot shift the second page. */
export function aheadRequests(
  current: Question,
  total: number | null,
  ahead: unknown,
): Question[] {
  const result: Question[] = []
  const valid = (id: unknown): id is string =>
    typeof id === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(id)
  if (!valid(current.id) || !isPage(current.page) || !isPage(total))
    return result
  if (!Array.isArray(ahead)) return result
  const ids = new Set([current.id.toLowerCase()])
  pagesToPrefetch(current.page, total).forEach((page, index) => {
    const item: unknown = ahead[index]
    if (!isRecord(item) || item.page !== page || !valid(item.id)) return
    const key = item.id.toLowerCase()
    if (ids.has(key)) return
    ids.add(key)
    result.push({ id: item.id, page })
  })
  return result
}

/**
 * The sentences of a `slide:text` answer, when they are worth sending for
 * translation: within the caps, with something to translate. The same test
 * as the page on screen passes, so both ask for the same sentences.
 */
export function askableSentences(
  texts: readonly string[],
  options: Readonly<{ caps: ReceiveCaps; target: Lang }>,
): readonly string[] | null {
  if (!withinCaps(texts, options.caps)) return null
  const normalized = normalizeSentences(texts)
  return normalized !== null && worthAsking(normalized, options.target)
    ? texts
    : null
}

/** A `slide:text` answer: whose it is, for which page, and the sentences. */
export function textAnswer(
  data: unknown,
): Readonly<{ id: string; page: number; texts: readonly string[] }> | null {
  if (!isRecord(data) || data.type !== TEXT_MESSAGE) return null
  const { id, page, texts } = data
  if (typeof id !== 'string' || !isPage(page) || !Array.isArray(texts))
    return null
  for (const text of texts) {
    if (typeof text !== 'string') return null
  }
  return { id, page, texts: texts as readonly string[] }
}

/** The id of a `slide:translated` message: the page on screen was translated. */
export function translatedId(data: unknown): string | null {
  return isRecord(data) &&
    data.type === TRANSLATED_MESSAGE &&
    typeof data.id === 'string'
    ? data.id
    : null
}
