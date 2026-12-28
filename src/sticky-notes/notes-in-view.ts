import type { ViewerNote } from './viewer-list'

/** What of the slides is seen now; null where the slides do not tell it. */
export type InView = Readonly<{ page: number | null; total: number | null }>

/** The page a note is shown on: the last one, where the slides have fewer than when
 * it was stuck (F48-AC129). */
export const pageOfNote = (
  { page }: Pick<ViewerNote, 'page'>,
  total: number | null,
) => (page !== null && total !== null ? Math.min(page, total) : page)

/**
 * Whether a note is on the page in view. One that has no page always is, and all
 * are where the slides do not tell theirs (F48-AC104, F48-AC147).
 */
export function isInView(
  note: Pick<ViewerNote, 'page'>,
  { page, total }: InView,
) {
  const on = pageOfNote(note, total)
  return on === null || page === null || on === page
}

/** What is left free over and under the notes that are brought to where they are seen. */
const EDGE = 12

/**
 * How far the notes are scrolled for those from `top` to `bottom` to be seen, which is
 * no further than that takes (F48-AC147). Where there is no room for all of them, it is
 * from the first on (F48-AC145).
 */
export function scrolledTo(
  { top, bottom }: Readonly<{ top: number; bottom: number }>,
  place: Readonly<{ scrolled: number; height: number }>,
) {
  const last = bottom + EDGE - place.height
  return Math.min(top - EDGE, Math.max(place.scrolled, last))
}
