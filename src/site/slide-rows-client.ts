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
/** A row is known by what its heading leads to. That of the new slides leads nowhere. */
const nameOf = (row: HTMLElement) =>
  row.closest('.poster')?.querySelector('a')?.getAttribute('href') ?? ''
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

/** Keeps where the rows of the page on screen stand, by its mark. */
export function keepRows(page: string) {
  moved.keep(
    page,
    rows()
      .filter(({ scrollLeft }) => scrollLeft > 0)
      .map((row) => [nameOf(row), slideOf(cardAtRest(row))]),
  )
}

/** Puts the rows of a page that is there again where they were left. */
export function putRows(page: string) {
  const kept = moved.of(page)
  if (!Array.isArray(kept)) return
  const slides = new Map<unknown, unknown>(kept.filter(Array.isArray) as [])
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
