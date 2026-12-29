import { MAX_PAGE, parseSharePath } from './path'

export type PageNavState =
  | { kind: 'hidden' }
  | { kind: 'page'; page: number }
  | { kind: 'seek'; page: number; total: number }

export function pageOfSlidePath(path: string | undefined): number | null {
  if (!path) return null
  const slide = parseSharePath(path)
  if (slide.kind === 'deck') return 1
  return slide.kind === 'page' ? slide.page : null
}

export function pageNavState(
  page: number | null,
  total: string | undefined,
): PageNavState {
  if (page === null || !Number.isInteger(page) || page < 1)
    return { kind: 'hidden' }
  const count = Number(total)
  if (total && /^\d+$/.test(total) && count >= page && count <= MAX_PAGE)
    return { kind: 'seek', page, total: count }
  return { kind: 'page', page }
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

export function seekFraction(state: PageNavState): number {
  if (state.kind !== 'seek' || state.total === 1) return 0
  return clamp((state.page - 1) / (state.total - 1), 0, 1)
}

export function pageAtFraction(fraction: number, total: number): number {
  if (Number.isNaN(fraction)) return 1
  return Math.round(clamp(fraction, 0, 1) * (total - 1)) + 1
}

export function seekKeyTarget(
  key: string,
  page: number,
  total: number,
): number | null {
  switch (key) {
    case 'ArrowLeft':
      return clamp(page - 1, 1, total)
    case 'ArrowRight':
      return clamp(page + 1, 1, total)
    case 'Home':
      return 1
    case 'End':
      return total
    default:
      return null
  }
}

/** The page as the vertical reading shows it for a moment, "3/24". */
export function pageNavLabel(state: PageNavState): string {
  switch (state.kind) {
    case 'hidden':
      return ''
    case 'page':
      return String(state.page)
    case 'seek':
      return state.page + '/' + state.total
  }
}

/** The page as it is read out, in the words of the page's language. */
export function pageNavWords(
  state: PageNavState,
  words: Readonly<{ page: string; pageOf: string }>,
): string {
  if (state.kind === 'hidden') return ''
  const whole =
    state.kind === 'seek'
      ? words.pageOf.replace('{total}', String(state.total))
      : words.page
  return whole.replace('{page}', String(state.page))
}

/**
 * A slide may report a page without its total for a moment while it swaps
 * one section for the next. Until the next report settles it, keep the total
 * known before, so the bar neither disappears nor drops the reader's focus.
 */
export function holdTotal(
  previous: PageNavState,
  next: PageNavState,
): PageNavState {
  if (
    previous.kind === 'seek' &&
    next.kind === 'page' &&
    next.page <= previous.total
  )
    return { kind: 'seek', page: next.page, total: previous.total }
  return next
}

export function fractionOfPointer(
  clientX: number,
  left: number,
  width: number,
): number {
  const fraction = (clientX - left) / width
  return width <= 0 || Number.isNaN(fraction) ? 0 : clamp(fraction, 0, 1)
}
