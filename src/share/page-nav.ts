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

export function pageNavLabel(state: PageNavState, compact: boolean): string {
  switch (state.kind) {
    case 'hidden':
      return ''
    case 'page':
      return String(state.page)
    case 'seek':
      return state.page + (compact ? '/' : ' / ') + state.total
  }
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

/**
 * How many characters the label needs at most while the total stays the same,
 * so the bar beside it keeps one length as the page's digits change.
 */
export function pageNavLabelChars(
  state: PageNavState,
  compact: boolean,
): number {
  return state.kind === 'seek'
    ? pageNavLabel({ ...state, page: state.total }, compact).length
    : pageNavLabel(state, compact).length
}

export function fractionOfPointer(
  clientX: number,
  left: number,
  width: number,
): number {
  const fraction = (clientX - left) / width
  return width <= 0 || Number.isNaN(fraction) ? 0 : clamp(fraction, 0, 1)
}
