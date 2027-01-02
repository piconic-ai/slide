// The rules of a sticky note, kept free of zod so the browser bundle can use
// them: zod v4 probes for `new Function` when it builds a schema, which the
// viewer's content security policy reports as a violation.
/** What a note was told apart by before the marker. The column is left (#1656). */
export const STICKY_COLORS = [
  'red',
  'orange',
  'yellow',
  'green',
  'navy',
] as const
export type StickyColor = (typeof STICKY_COLORS)[number]
export const DEFAULT_STICKY_COLOR = 'yellow' satisfies StickyColor
export const NOTE_MAX_CODE_POINTS = 300
/** How many notes one reader may have on some slides (F48-AC101). */
export const NOTES_PER_SLIDES = 200
/** The count appears once the memo passes 90% of the limit. */
export const NOTE_COUNT_FROM = NOTE_MAX_CODE_POINTS * 0.9
export const PAGE_MIN = 1
export const PAGE_MAX = 9999

export const noteLength = (text: string) => [...text].length

export const noteFits = (text: string) =>
  noteLength(text) <= NOTE_MAX_CODE_POINTS

/** The "271/300" under the memo: absent until near the limit, then red at it. */
export function noteCount(length: number) {
  return {
    text: length > NOTE_COUNT_FROM ? length + '/' + NOTE_MAX_CODE_POINTS : '',
    full: length >= NOTE_MAX_CODE_POINTS,
  }
}

export const isStickyPage = (value: unknown): value is number =>
  typeof value === 'number' &&
  Number.isInteger(value) &&
  value >= PAGE_MIN &&
  value <= PAGE_MAX
