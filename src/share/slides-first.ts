/**
 * Says on the root of a page of slides that its reader has not read on yet: where the
 * screen is not wide, nothing is to be seen under the title (F03-AC285). It is there before
 * the page is drawn (slides-first-client.ts), and for good gone once they do.
 */
export const SLIDES_FIRST = 'data-slides-first'

/**
 * On the root as well: the slides are not there yet, and the picture of their first page
 * stands in their place (first-picture-client.ts, F03-AC290). It says GOING while that
 * fades into them: the slides may be in another face here, or break their lines elsewhere.
 */
export const FIRST_PICTURE = 'data-first-picture'
/** Also a class of the cover that a list was left by, which goes the same way (F53-AC4). */
export const GOING = 'going'
export const FADE_MS = 180
