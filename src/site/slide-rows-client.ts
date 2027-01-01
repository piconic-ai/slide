import { keptByPage } from './kept-by-page-client'
import { seenMost } from './looked-slide'
import { isInRow, moveRow } from './row-client'

/**
 * At which slide the rows stand that a reader has moved sideways (F44-AC60). A browser
 * that reads a page again puts only the page itself back to its place (F53-AC22). It is
 * the slide and not the distance: the screen may be turned, and slides added, meanwhile.
 */
const moved = keptByPage('slide:rows')

const rows = () => [...document.querySelectorAll<HTMLElement>('.slide-row')]
/** A row is known by what its heading leads to, or by the heading where that leads nowhere. */
const nameOf = (row: HTMLElement) =>
  row.closest('.poster')?.querySelector('a')?.getAttribute('href') ??
  row.getAttribute('aria-labelledby') ??
  ''
const slideOf = (card: HTMLElement) =>
  card.querySelector('a.slide')?.getAttribute('href')
/** Without those that the page keeps hidden until more are asked for. */
const cardsOf = (row: HTMLElement) =>
  ([...row.children] as HTMLElement[]).filter(
    (card) => card.getClientRects().length > 0,
  )

/**
 * The card that a row stands at, which is the one that is looked at. At the end of a row
 * the last one stands at the far side, with most of the one before beside it.
 */
function cardAtRest(row: HTMLElement) {
  const { left: from, right: to } = row.getBoundingClientRect()
  const cards = cardsOf(row).map((card) => {
    const { left, right } = card.getBoundingClientRect()
    return { card, left: left - from, right: right - from }
  })
  return seenMost(cards, to - from).card
}

function slidesOf(page: string) {
  const kept = moved.of(page)
  return new Map<unknown, unknown>(
    Array.isArray(kept) ? (kept.filter(Array.isArray) as []) : [],
  )
}

/**
 * Keeps where the rows of the page on screen stand, by its mark. One that is not there,
 * as its list has not come or has been taken away already, stays as it was kept.
 */
export function keepRows(page: string) {
  const slides = slidesOf(page)
  for (const row of rows())
    if (row.scrollLeft > 0) slides.set(nameOf(row), slideOf(cardAtRest(row)))
    else slides.delete(nameOf(row))
  moved.keep(page, [...slides])
}

/** Puts the rows of a page that is there again where they were left. */
export function putRows(page: string) {
  const slides = slidesOf(page)
  for (const row of rows()) {
    const slide = slides.get(nameOf(row))
    const card = cardsOf(row).find((each) => slideOf(each) === slide)
    if (slide !== undefined && card) moveRow(card, 'instant')
  }
}

/**
 * A browser counts a card as in sight by the edge of it that shows. One that is reached
 * by the keyboard is brought there whole.
 */
export function mountSlideRows() {
  document.addEventListener('focusin', ({ target }) => {
    if (!(target instanceof Element) || !target.matches(':focus-visible'))
      return
    const card = target.closest<HTMLElement>('.slide-row > *')
    if (card && !isInRow(card)) moveRow(card, 'instant')
  })
}
