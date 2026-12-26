/**
 * How wide a cover of a list is at most (slide-list-style.ts), for the browser
 * to choose its image by. This file reaches the browser and reads nothing.
 */
import { AS_SMALL } from './poster-shape'

/** The rows of a wide screen (DESIGN.md, "一覧"). */
const WIDE = [
  '(min-width: 1680px) and (min-height: 481px) 232px',
  '(min-width: 1100px) and (min-height: 481px) min((100vw - 180px) / 4, 310px)',
  '(min-width: 761px) and (orientation: landscape) and (min-height: 481px) calc((100vw - 140px) / 3)',
]

/**
 * The new slides of the top page: two in a row on a phone too, where a cover is
 * no wider than the smaller image is for, which it then takes at any density
 * (F44-AC52).
 */
export const NEW_SLIDE_SIZES = [
  ...WIDE,
  '(min-width: 530px) calc((100vw - 50px) / 2)',
  AS_SMALL,
].join(', ')
