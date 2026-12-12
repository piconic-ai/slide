import { MAX_PAGE, parsePage } from './path'

export const READING_FRAME_WIDTH = 1280
export const READING_FRAME_HEIGHT = 720

export function readingScale(boxWidth: number): number | null {
  return Number.isFinite(boxWidth) && boxWidth > 0
    ? boxWidth / READING_FRAME_WIDTH
    : null
}

export type ProbeReport = { page: number; total: number | null }

export function probedTotal(
  requested: number,
  reports: readonly ProbeReport[],
): number | null {
  if (!Number.isInteger(requested) || requested < 1 || requested > MAX_PAGE)
    return null

  let reported: number | null = null
  let highestClampedPage: number | null = null
  for (const { page, total } of reports) {
    if (!Number.isInteger(page) || page < 1) continue
    if (
      total !== null &&
      Number.isInteger(total) &&
      total >= page &&
      total <= MAX_PAGE
    ) {
      reported = total
    }
    if (page < requested)
      highestClampedPage = Math.max(highestClampedPage ?? 0, page)
  }
  return reported ?? highestClampedPage
}

export function readingTotal(
  viewerTotal: number | null,
  reported: number | null,
  probed: number | null = null,
): number | null {
  return reported ?? viewerTotal ?? probed
}

export function readingPageCount(
  slideTotal: string | undefined,
): number | null {
  if (!slideTotal || slideTotal.startsWith('0')) return null
  return parsePage(slideTotal)
}

export function readingDeckUrl(frame: {
  src: string
  origin?: string
}): string {
  const url = new URL(frame.origin || frame.src)
  return url.origin + url.pathname
}

export function readingPageSources(deckUrl: string, count: number): string[] {
  const base = deckUrl.split('#', 1)[0]
  return Array.from({ length: count }, (_, index) => base + '#' + (index + 1))
}

export function readingPageTitle(template: string, page: number): string {
  return template.replace('{n}', String(page))
}
