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
