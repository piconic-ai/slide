import { coverShotPath, MAX_SHOT_PAGE, pageShotPath } from '../covers/shot'
import { deploymentOrigin } from '../preview/origin'
import type { Lang } from '../site/i18n'
import { translatedImagePath } from './translated-image'

/**
 * The path, or for a file of the deck the URL, of a deployment's cover: the
 * image its deck names, or else the first slide as the service takes it.
 */
export const coverUrl = (
  contentBase: URL,
  deploymentId: string,
  coverPath: string | null,
) =>
  coverPath === null
    ? coverShotPath(deploymentId)
    : `${deploymentOrigin(contentBase, deploymentId)}/${coverPath
        .split('/')
        .map(encodeURIComponent)
        .join('/')}`

/** Which covers are kept in the language of a reader, by the version of their slides. */
export type KeptCovers = Readonly<{
  language: Lang
  covers: ReadonlySet<string>
}>

/** The same cover as a reader is shown it: in their language, where it is kept in it (F50-AC317). */
export const shownCoverUrl = (
  contentBase: URL,
  deploymentId: string,
  coverPath: string | null,
  kept: KeptCovers | undefined,
) => {
  const own = coverUrl(contentBase, deploymentId, coverPath)
  if (!kept?.covers.has(deploymentId)) return own
  return translatedImagePath(own, kept.language) ?? own
}

/**
 * The path or URL of the image a share URL offers to services that preview
 * links. A URL that names a page offers that page as the service takes it,
 * whatever cover the deck names, when the page is one the service takes.
 * Every version tells its page (the page script goes into its top page as
 * it is served), so every version has its pages taken. Every other URL
 * offers the cover, as the URL without a page always does.
 */
export const previewImageUrl = (
  contentBase: URL,
  shared: Readonly<{ id: string; coverPath: string | null }>,
  page: number | null,
) =>
  page !== null && page <= MAX_SHOT_PAGE
    ? pageShotPath(shared.id, page)
    : coverUrl(contentBase, shared.id, shared.coverPath)
