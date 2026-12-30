import { smallCoverPath } from '../covers/small-cover-path'

export type FirstPicture = Readonly<{ src: string; loading: 'eager' | 'lazy' }>

/**
 * The first page of a version as the service takes it, which stands in the place of the
 * slides until they are there (F03-AC290). Null where that is not what one is about to
 * see: another page, or a deck that names a cover of its own, whatever that shows. Slides
 * that only their author may see are not taken. Whom a page of ours led here may have
 * brought the cover of a list, and so it is not sent for before it is seen.
 */
export function firstPicture(
  shared: Readonly<{ id: string; coverPath: string | null }>,
  {
    page,
    isPreview,
    isLedHere,
  }: Readonly<{ page: number | null; isPreview: boolean; isLedHere: boolean }>,
): FirstPicture | null {
  if (isPreview || (page ?? 1) !== 1 || shared.coverPath !== null) return null
  return {
    src: smallCoverPath({ kind: 'deployment', id: shared.id }, 960),
    loading: isLedHere ? 'lazy' : 'eager',
  }
}
