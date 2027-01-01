import { shownCoverUrl, type KeptCovers } from '../share/cover'
import type { DeckSlug } from '../decks/deck-id'
import type { Handle } from '../share/handle'
import { listedSlidePath, type ListedSource } from '../share/listed-source'
import { profilePath } from '../share/path'

/** A slide of an author here, as a compact card shows it. */
export type CompactDeck = Readonly<{
  handle: Handle
  slug: DeckSlug
  title: string | null
  publishedAt: number
  avatarUrl: string | null
}> &
  ListedSource

export const compactDeckOf = (
  talk: CompactDeck,
  contentBase: URL | null,
  kept?: KeptCovers,
) => ({
  name: talk.title ?? talk.slug,
  href: listedSlidePath(talk),
  handle: talk.handle,
  avatarUrl: talk.avatarUrl,
  authorHref: profilePath(talk.handle),
  coverUrl:
    contentBase && talk.deploymentId
      ? shownCoverUrl(contentBase, talk.deploymentId, talk.coverPath, kept)
      : null,
  deploymentId: talk.deploymentId,
})
