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
 * are where the slides do not tell theirs (F48-AC104, F48-AC114).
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
 * no further than that takes (F48-AC114). Where there is no room for all of them, one
 * who comes to them sees the first ones, and one who is there stays among them
 * (F48-AC145).
 */
export function scrolledTo(
  { top, bottom }: Readonly<{ top: number; bottom: number }>,
  place: Readonly<{ scrolled: number; height: number }>,
  isComing: boolean,
) {
  const first = top - EDGE
  const last = bottom + EDGE - place.height
  if (isComing && last > first) return first
  const [least, most] = first < last ? [first, last] : [last, first]
  return Math.min(Math.max(place.scrolled, least), most)
}
