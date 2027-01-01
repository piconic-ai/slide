import { previewPages } from '../covers/shot'
import { coloursOf } from '../decks/slide-colours'
import { deckName } from '../share/list-pages'
import { profilePath, sharePath } from '../share/path'
import type { HomeSlide } from './home-slides'
import type { NewSlide } from './home-slides-store'
import { coverAuthorOf } from './shown-slide'

/** A slide as its card shows it, with every address made. */
export const toHomeSlide = (
  slide: NewSlide,
  /** Whether there is an origin that slides are taken from. */
  covered: boolean,
  eligibility?: ReadonlyMap<string, boolean>,
): HomeSlide => ({
  name: deckName(slide),
  href: sharePath(slide.handle, slide.slug),
  speaker: slide.authorName ?? `@${slide.handle}`,
  event: slide.firstEventId === null ? null : (slide.event ?? ''),
  author: coverAuthorOf(slide.authorName || slide.handle, slide.avatarUrl),
  authorName: slide.authorName || slide.handle,
  authorHref: profilePath(slide.handle),
  handle: slide.handle,
  slug: slide.slug,
  publishedAt: new Date(slide.publishedAt * 1000).toISOString(),
  cover: covered ? { kind: 'deployment', id: slide.deploymentId } : null,
  ownCover: slide.coverPath !== null,
  colours: slide.colours ?? coloursOf(slide.deckId),
  previewPages: covered ? previewPages(slide.deploymentId) : [],
  ...(eligibility && {
    translationAllowed: eligibility.get(slide.deploymentId) === true,
  }),
})
