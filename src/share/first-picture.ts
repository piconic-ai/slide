import { smallCoverPath } from '../covers/small-cover-path'

/**
 * The first page of a version as the service takes it, which stands in the place of the
 * slides until they are there (F03-AC290). Null where that is not what one is about to
 * see: another page, or a deck that names a cover of its own, whatever that shows. Slides
 * that only their author may see are not taken.
 */
export const firstPicture = (
  shared: Readonly<{ id: string; coverPath: string | null }>,
  { page, isPreview }: Readonly<{ page: number | null; isPreview: boolean }>,
) =>
  !isPreview && (page ?? 1) === 1 && shared.coverPath === null
    ? smallCoverPath({ kind: 'deployment', id: shared.id }, 960)
    : null
