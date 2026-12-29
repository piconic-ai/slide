/**
 * Says on the root of a page of slides that its reader has not read on yet: where the
 * screen is not wide, nothing is to be seen under the title (F03-AC285). It is there before
 * the page is drawn (slides-first-client.ts), and for good gone once they do.
 */
export const SLIDES_FIRST = 'data-slides-first'
