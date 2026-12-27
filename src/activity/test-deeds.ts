import type { DeckSlug } from '../decks/deck-id'
import type { Handle } from '../share/handle'
import { sharePath } from '../share/path'
import { listedDeck } from '../site/listed-slide'
import type { ListNote } from '../sticky-notes/list'
import type { Followed, PublishedSlide } from './activity'

/** A time in Japan, in seconds, such as '2026-12-27 19:30'. */
export const at = (time: string) =>
  Date.parse(time.replace(' ', 'T') + ':00+09:00') / 1000

const listed = (deckId: string, title: string, handle: string) =>
  listedDeck({
    deckId,
    handle: handle as Handle,
    slug: deckId as DeckSlug,
    title,
    colours: 'mikan',
    authorName: null,
    deploymentId: 'version-of-' + deckId,
    coverPath: null,
  })

/** A note on a deck that everybody can read, but for what is given. */
export function noteOn(
  deckId: string,
  time: string,
  given: Partial<Omit<ListNote, 'deckId' | 'externalUrl' | 'createdAt'>> = {},
): ListNote {
  const slide = listed(deckId, 'Title of ' + deckId, 'speaker')
  return {
    deckId,
    id: `${deckId} ${time}`,
    page: 1,
    note: 'Memo',
    color: 'yellow',
    marked: false,
    createdAt: at(time),
    slide: {
      kind: 'readable',
      handle: 'speaker' as Handle,
      author: 'speaker' as Handle,
      slug: deckId as DeckSlug,
      title: slide.title,
    },
    look: { kind: 'open', slide, deckId },
    ...given,
  }
}
/** What is left of slides that nobody can read any more. */
export const goneSlide = {
  look: { kind: 'closed' },
  slide: { kind: 'gone', title: 'Old title', author: 'gone-author' },
} as const
/** Slides that the operator hid: not even that. */
export const hiddenSlide = {
  look: { kind: 'closed' },
  slide: { kind: 'hidden' },
} as const

export const published = (
  deckId: string,
  time: string,
  articleAt: string | null = null,
): PublishedSlide => ({
  deckId,
  at: at(time),
  articleAt: articleAt === null ? null : at(articleAt),
  handle: 'me' as Handle,
  slide: listed(deckId, 'Title of ' + deckId, 'me'),
})

export const followed = (
  handle: string,
  time: string,
  given: Partial<Followed> = {},
): Followed => ({
  kind: 'person',
  at: at(time),
  name: handle,
  handle: handle as Handle,
  picture: null,
  ...given,
})

/** The path of a page of the slides of a test. */
export const pathOf = (deckId: string, page?: number) =>
  sharePath('speaker' as Handle, deckId as DeckSlug, page)
