/** The size of the day printed beside a note's frame, in px: `--text-note`. */
const DAY_FONT_PX = 15

/** A little room so a font that runs wider does not wrap the day. */
const SLACK_PX = 2

// Fullwidth and CJK characters take the full em; the rest are estimated from
// the shapes the days use (digits, a space or comma, letters).
const FULL_WIDTH = /[ᄀ-ᇿ⺀-꓏가-힣豈-﫿＀-｠￠-￦]/u
const DIGIT = /\p{Nd}/u
const NARROW = /[\s,.\-/]/u

function emWidth(char: string): number {
  if (FULL_WIDTH.test(char)) return 1
  if (DIGIT.test(char)) return 0.56
  if (NARROW.test(char)) return 0.3
  return 0.62
}

/**
 * The room beside a frame comes in these steps, in px, because the page's CSP
 * does not allow a width in a style attribute: the list carries one of them
 * in `data-day-width`, and the styles below hold one rule for each.
 * The last is the most a day can need (the year and a long month).
 */
export const DAY_WIDTH_STEPS = [
  40, 48, 56, 64, 72, 80, 88, 96, 104, 112, 120, 128,
] as const

export type DayWidth = (typeof DAY_WIDTH_STEPS)[number]

/**
 * The room a list needs beside its frames for the days it shows: the step
 * that fits the widest of them. The frame and its day then fill the list, and
 * every frame has the same width. Null when no day is shown.
 */
export function dayColumnWidth(days: readonly string[]): DayWidth | null {
  let widest = 0
  for (const day of days) {
    let em = 0
    for (const char of day) em += emWidth(char)
    widest = Math.max(widest, em)
  }
  if (widest === 0) return null
  const px = Math.ceil(widest * DAY_FONT_PX) + SLACK_PX
  return (
    DAY_WIDTH_STEPS.find((step) => step >= px) ??
    DAY_WIDTH_STEPS[DAY_WIDTH_STEPS.length - 1]
  )
}

/** The room beside the frame for each step, and the gap to the day (8px). */
export const dayWidthCss = DAY_WIDTH_STEPS.map(
  (step) =>
    `:where(.notes-list[data-day-width='${step}']) .note-entry { margin-inline-end: ${step + 8}px; }`,
).join('\n')
