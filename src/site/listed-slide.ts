import { previewPages } from '../covers/shot'
import type { PresentedAt } from '../events/store'
import { profilePath } from '../share/path'
import { eventPagePath } from '../links/link-address'
import {
  shownDeck,
  shownTalk,
  type ListedEvent,
  type ShownDeck,
  type ShownSlide,
  type ShownTalk,
} from './shown-slide'

/** A slide as a list shows it: its cover, and under it who spoke, or where. */
export type ListedSlide = ShownSlide &
  Readonly<{
    /** Null when there is none to name; without a way to it when it has no page here. */
    under: Readonly<{ name: string; href: string | null }> | null
    /** Whether the cover is a picture of the author's own, not of the slide. */
    ownCover: boolean
    /** Images of its first pages, for a mouse that moves over it. */
    previewPages: readonly string[]
  }>

const listed = (
  deck: ShownDeck,
  event: ListedEvent | null,
  under: ListedSlide['under'],
): ListedSlide => ({
  ...shownDeck(deck, event),
  under,
  ownCover: deck.coverPath !== null,
  previewPages:
    deck.deploymentId === null ? [] : previewPages(deck.deploymentId),
})

/** One of an author here. */
export const listedDeck = (deck: ShownDeck, event: ListedEvent | null = null) =>
  listed(deck, event, {
    name: deck.authorName || deck.handle,
    href: profilePath(deck.handle),
  })

/** What the page of a slide names of where it was presented; see `ShownSlide`. */
export const firstEventOf = (at: PresentedAt | undefined) =>
  at === undefined ? null : at.isFirst ? at.name : ''

/** One on the page of its author, under which stands where it was presented. */
export const presentedDeck = (
  deck: ShownDeck,
  at: PresentedAt | undefined,
): ListedSlide => ({
  ...listed(
    deck,
    null,
    at?.name ? { name: at.name, href: eventPagePath(at.url) } : null,
  ),
  event: firstEventOf(at),
})

/** One a community listed from another site: its speaker has no page here. */
export const listedTalk = (
  talk: ShownTalk,
  event: ListedEvent | null = null,
): ListedSlide => ({
  ...shownTalk(talk, event),
  under: talk.presenter ? { name: talk.presenter, href: null } : null,
  ownCover: false,
  previewPages: [],
})
