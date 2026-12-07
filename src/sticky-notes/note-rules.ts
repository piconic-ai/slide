import { COMMUNITY_COLORS } from '../site/cover-pattern'

// The rules of a sticky note, kept free of zod so the browser bundle can use
// them: zod v4 probes for `new Function` when it builds a schema, which the
// viewer's content security policy reports as a violation.
export const STICKY_COLORS = COMMUNITY_COLORS
export type StickyColor = (typeof STICKY_COLORS)[number]
export const DEFAULT_STICKY_COLOR = 'yellow' satisfies StickyColor
export const NOTE_MAX_CODE_POINTS = 1000
export const PAGE_MIN = 1
export const PAGE_MAX = 9999

export const isStickyColor = (value: unknown): value is StickyColor =>
  STICKY_COLORS.some((color) => color === value)

export const noteFits = (text: string) =>
  [...text].length <= NOTE_MAX_CODE_POINTS

export const isStickyPage = (value: unknown): value is number =>
  typeof value === 'number' &&
  Number.isInteger(value) &&
  value >= PAGE_MIN &&
  value <= PAGE_MAX

export type NewNoteCheck =
  | {
      success: true
      data: { note: string; color: StickyColor; page: number | null }
    }
  | { success: false; field: 'note' | 'color' | 'page' }

/** What the form holds, checked the way the server's schema checks it. */
export function checkNewNote(
  note: unknown,
  color: unknown,
  page: number | null,
): NewNoteCheck {
  if (typeof note !== 'string' || !noteFits(note))
    return { success: false, field: 'note' }
  if (!isStickyColor(color)) return { success: false, field: 'color' }
  if (page !== null && !isStickyPage(page))
    return { success: false, field: 'page' }
  return { success: true, data: { note, color, page } }
}
