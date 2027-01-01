import { keptByPage } from './kept-by-page-client'

/**
 * Where the rows of slides stand that a reader has moved sideways (F44-AC60). A browser
 * that reads a page again puts only the page itself back to its place (F53-AC22).
 */
const moved = keptByPage('slide:rows')

/**
 * A row is known by its first slide, as there may be others over it by now. The same
 * one may be the first of several, which stay in their order.
 */
const firstOf = (row: Element) =>
  row.querySelector('a.slide')?.getAttribute('href')
const rows = () => [...document.querySelectorAll('.slide-row')]

/** Keeps where the rows of the page on screen stand, by its mark. */
export function keepRows(page: string) {
  moved.keep(
    page,
    rows().map((row) => [firstOf(row), row.scrollLeft]),
  )
}

/** Puts the rows of a page that is there again where they were left. */
export function putRows(page: string) {
  const kept = moved.of(page)
  if (!Array.isArray(kept)) return
  const places: unknown[][] = kept.filter(Array.isArray)
  for (const row of rows()) {
    const first = firstOf(row)
    const at = places.findIndex(([slide]) => slide === first)
    const [place] = at < 0 ? [] : places.splice(at, 1)
    if (typeof place?.[1] === 'number') row.scrollLeft = place[1]
  }
}
