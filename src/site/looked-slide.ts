/** Where a cover stands on the screen. */
type Standing = Readonly<{
  top: number
  bottom: number
  left: number
  right: number
}>
/** The screen, and how much of the page is over it and under it. */
type Screen = Readonly<{
  width: number
  height: number
  above: number
  below: number
}>

/** Where a reader looks, and how far around it, as parts of the height of the screen. */
const SIGHT = 0.42
const REACH = 0.4

type Across = Pick<Standing, 'left' | 'right'>

/** How much of a cover is on the screen, from one side to the other. */
const seenOf = ({ left, right }: Across, width: number) =>
  Math.min(right, width) - Math.max(left, 0)

/** The one of a row that is seen the most; the first of those that are seen alike. */
export const seenMost = <T extends Across>(row: readonly T[], width: number) =>
  row.reduce((most, cover) =>
    seenOf(cover, width) > seenOf(most, width) ? cover : most,
  )

/**
 * Those of a row that have a turn. A row that reaches past the screen is moved
 * sideways (F44-AC60), and its turn is that of the cover that is seen the most.
 */
function withTurn<T extends Standing>(row: readonly T[], width: number) {
  if (row.every(({ left, right }) => left >= 0 && right <= width)) return row
  return [seenMost(row, width)]
}

/**
 * The turns that the covers have, from the first that is read to the last: those of
 * one row have theirs one after the other while the row goes by.
 */
function turnsOf(covers: readonly Standing[], width: number) {
  const read = covers
    .map((cover, n) => ({ n, ...cover }))
    // One that the page keeps hidden has no height, and no turn.
    .filter(({ top, bottom }) => bottom > top)
    .sort((a, b) => a.top - b.top)
  const turns: { n: number; at: number }[] = []
  for (let first = 0, next = 0; first < read.length; first = next) {
    const { top, bottom } = read[first]!
    // Those of one row may differ by a part of a pixel, as their names do in height.
    while (next < read.length && read[next]!.top - top < 1) next += 1
    const inRow = read.slice(first, next).sort((a, b) => a.left - b.left)
    const row = withTurn(inRow, width)
    const step = (bottom - top) / row.length
    for (const [place, { n }] of row.entries())
      turns.push({ n, at: top + step * (place + 0.5) })
  }
  return turns
}

/**
 * The height at which the reader looks. It is the same all the way down a page, but
 * where the first cover stands higher as the page begins, or the last one lower as it
 * ends: there it goes along with the page, as fast as it must to have been at both.
 */
function lineOfSight(
  first: number,
  last: number,
  { height, above, below }: Screen,
) {
  const sight = height * SIGHT
  const begin = Math.min(sight, first + above)
  const end = Math.max(sight, last - below)
  const way = above + below
  if (way <= 0) return begin
  const pace = Math.max(1, (end - begin) / way)
  return (
    Math.min(sight, begin + pace * above) +
    Math.max(0, end - pace * below - sight)
  )
}

/**
 * Which of the covers is looked at, null where none is near enough. The first has its
 * turn where the page begins and the last where it ends, wherever they stand there.
 */
export function lookedAt(covers: readonly Standing[], screen: Screen) {
  const turns = turnsOf(covers, screen.width)
  const [first, last] = [turns[0], turns.at(-1)]
  if (!first || !last) return null
  const line = lineOfSight(first.at, last.at, screen)
  const away = (turn: { at: number }) => Math.abs(turn.at - line)
  const looked = turns.reduce((nearest, turn) =>
    away(turn) < away(nearest) ? turn : nearest,
  )
  return away(looked) <= screen.height * REACH ? looked.n : null
}
