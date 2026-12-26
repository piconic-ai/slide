import { previewPages } from '../covers/shot'
import type { ListedSource } from '../share/listed-source'
import { profilePath } from '../share/path'
import {
  shownDeck,
  shownTalk,
  type ShownDeck,
  type ShownSlide,
  type ShownTalk,
} from './shown-slide'

/** A slide as a list shows it: its cover, and under it who spoke. */
export type ListedSlide = ShownSlide &
  Readonly<{
    /** Null when nobody was named; without a page when they have none here. */
    by: Readonly<{ name: string; href: string | null }> | null
    /** Whether the cover is a picture of the author's own, not of the slide. */
    ownCover: boolean
    /** Images of its first pages, for a mouse that moves over it. */
    previewPages: readonly string[]
  }>

/** One of an author here. */
export const listedDeck = (
  deck: ShownDeck & ListedSource & Readonly<{ authorName: string | null }>,
): ListedSlide => ({
  ...shownDeck(deck),
  by: {
    name: deck.authorName || deck.handle,
    href: profilePath(deck.handle),
  },
  ownCover: deck.coverPath !== null,
  previewPages:
    deck.deploymentId === null ? [] : previewPages(deck.deploymentId),
})

/** One a community listed from another site: its speaker has no page here. */
export const listedTalk = (
  talk: ShownTalk & Readonly<{ presenter: string }>,
): ListedSlide => ({
  ...shownTalk(talk),
  by: talk.presenter ? { name: talk.presenter, href: null } : null,
  ownCover: false,
  previewPages: [],
})
