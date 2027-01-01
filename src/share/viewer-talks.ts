import type { DeckSlug } from '../decks/deck-id'
import { coloursOf, type SlideColours } from '../decks/slide-colours'
import { eventNameOf } from '../links/link-heading'
import { coverAuthorOf, type ShownSlide } from '../site/shown-slide'
import type { Handle } from './handle'
import { sharePath } from './path'
import type { ViewerCitations } from './viewer-citations'
import type { ViewerEvent } from './viewer-event'

/** How many cards a section of other talks shows at most (D-56). */
export const SECTION_TALKS = 8

/** From this many other talks of the same event on, it has its own section. */
export const EVENT_SECTION_FROM = 4

/** A public talk, as readers open it. */
export type Talk = Readonly<{
  deckId: string
  handle: Handle
  authorName: string | null
  avatarUrl: string | null
  slug: DeckSlug
  title: string | null
  deploymentId: string
  /** A picture of the author's own for its cover; null for its first page. */
  coverPath: string | null
  /** The event that its page names: every talk has one. */
  firstEventId: number | null
  /** What its author chose, if anything. */
  colours: SlideColours | null
}>

/**
 * The public talks read for the event the sections are decided by (the
 * first one added, D-57), newest first, the slides being viewed left out.
 * `otherEvents` is the other events' talks of its community, none of them a
 * talk of this event too; with no community, there are none.
 */
export type TalksRead = Readonly<{
  event: ViewerEvent
  sameEvent: readonly Talk[]
  otherEvents: readonly Talk[]
}>

/** The two sections under the viewer; an empty one is not drawn. */
export type TalkSections<T> = Readonly<{
  sameEvent: readonly T[]
  sameCommunity: readonly T[]
}>

/**
 * Which talks each section shows (D-56, F24-AC42 to F24-AC47, F24-AC55). With four or
 * more other talks of the same event, they have their own section and the
 * community's section holds its other events' talks. With fewer, there is
 * the community's section alone, the same event's talks first. An event in
 * no community has the event's section alone. A slide already on the
 * viewer's lists of citations (`shown`, by share path) is left out, so none
 * shows twice; how many talks the event has is counted before that. Each
 * section holds up to SECTION_TALKS.
 */
export function planTalkSections(
  read: TalksRead | null,
  shown: ReadonlySet<string>,
): TalkSections<Talk> {
  if (read === null) return { sameEvent: [], sameCommunity: [] }
  const fresh = (talks: readonly Talk[]) =>
    talks
      .filter((talk) => !shown.has(sharePath(talk.handle, talk.slug)))
      .slice(0, SECTION_TALKS)
  if (read.event.community === null)
    return { sameEvent: fresh(read.sameEvent), sameCommunity: [] }
  if (read.sameEvent.length >= EVENT_SECTION_FROM)
    return {
      sameEvent: fresh(read.sameEvent),
      sameCommunity: fresh(read.otherEvents),
    }
  return {
    sameEvent: [],
    sameCommunity: fresh([...read.sameEvent, ...read.otherEvents]),
  }
}

/** The sections of other talks as the viewer draws them, a poster each. */
export type ViewerTalks = TalkSections<ShownSlide> &
  Readonly<{
    /** The event the sections are of; null when there is none. */
    event: ViewerEvent | null
  }>

export const NO_TALKS: ViewerTalks = {
  event: null,
  sameEvent: [],
  sameCommunity: [],
}

/**
 * The sections of other talks, as the slides of their posters, leaving out the
 * slides the viewer's lists of citations show.
 */
export function toViewerTalks(
  read: TalksRead | null,
  citations: ViewerCitations,
): ViewerTalks {
  const shown = new Set(
    [...citations.cites.shown, ...citations.citedBy.shown].map(
      (card) => card.href,
    ),
  )
  const sections = planTalkSections(read, shown)
  const slide = (talk: Talk): ShownSlide => ({
    title: talk.title ?? talk.slug,
    speaker: talk.authorName ?? `@${talk.handle}`,
    author: coverAuthorOf(talk.authorName || talk.handle, talk.avatarUrl),
    event:
      read && read.event.id === talk.firstEventId
        ? eventNameOf(read.event)
        : '',
    href: sharePath(talk.handle, talk.slug),
    cover: { kind: 'deployment', id: talk.deploymentId },
    ownCover: talk.coverPath !== null,
    colours: talk.colours ?? coloursOf(talk.deckId),
  })
  return {
    event: read?.event ?? null,
    sameEvent: sections.sameEvent.map(slide),
    sameCommunity: sections.sameCommunity.map(slide),
  }
}
