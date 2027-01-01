/** @jsxImportSource hono/jsx */
import { SlideCard } from '@/components/SlideCard'
import { dayFormats } from '../share/dates'
import type { ListTitle } from '../share/list-title-translation'
import type { Lang } from '../site/i18n'
import { listedDeck, type ListedSlide } from '../site/listed-slide'
import { NEW_SLIDE_SIZES } from '../site/slide-list-shape'
import { citedCountText, citedKey } from './cited-count'
import { shorten, type Shortened } from './citing'
import type { CitedDeck } from './store'

/** A deck on one side of a citation, as its card shows it. */
export type CitationCard = Readonly<{
  slide: ListedSlide
  translation?: ListTitle
  /** When the version readers see became ready, in seconds. */
  publishedAt: number
  /** How many decks cite it, as the reader may see them; 0 shows nothing. */
  citedBy: number
}>

export type SourcedCard = CitationCard & Readonly<{ source: CitedDeck }>

export type SourcedCitations = Readonly<{
  cites: Shortened<SourcedCard>
  citedBy: Shortened<SourcedCard>
}>

/**
 * What the card of a deck shows, with links already made. No page of it is shown under the
 * mouse: these lists come after their page, and nothing there would answer to it.
 */
export const toCitationCard = (
  deck: CitedDeck,
  citedBy: ReadonlyMap<string, number> = new Map(),
): CitationCard => ({
  slide: { ...listedDeck(deck), previewPages: [] },
  publishedAt: deck.at,
  citedBy: citedBy.get(citedKey(deck.handle, deck.slug)) ?? 0,
})

/**
 * The title of a slide, where a list also says what it has to do with another. It can be
 * pressed as the cover over it, which is called the same: the keyboard and a screen
 * reader come to that one alone.
 */
export const citedTitle = (slide: ListedSlide) => (
  <a class="citation-title" href={slide.href} tabindex={-1} aria-hidden="true">
    {slide.title}
  </a>
)

/** Under a cover: its title, the day it was published, and how many decks cite it. */
const noteOf = (card: CitationCard, lang: Lang) => {
  const at = new Date(card.publishedAt * 1000)
  const cited = citedCountText(card.citedBy, lang)
  return (
    <>
      {citedTitle(card.slide)}
      <p class="citation-line">
        <time datetime={at.toISOString()}>{dayFormats[lang].format(at)}</time>
        {cited !== null && <span class="card-cited">{cited}</span>}
      </p>
    </>
  )
}

/**
 * The decks on one side of a citation, which a phone has in a row as the posters that
 * follow them. No deck runs here.
 */
export const citationCards = (
  cards: readonly CitationCard[],
  lang: Lang,
  labelledBy: string,
) => (
  <ul class="slide-list slide-row citation-list" aria-labelledby={labelledBy}>
    {cards.map((card) => (
      <SlideCard
        slide={card.slide}
        sizes={NEW_SLIDE_SIZES}
        translation={card.translation}
        note={noteOf(card, lang)}
      />
    ))}
  </ul>
)

/**
 * Both sides of a deck's citations as the viewer shows them: the first few
 * cards of each, and how many more there are. The citing side comes already
 * cut, with its count; the cited side comes whole.
 */
export const toViewerCitations = (
  read: Readonly<{
    cites: readonly CitedDeck[]
    citedBy: Readonly<{ decks: readonly CitedDeck[]; total: number }>
  }>,
  /** How many decks cite each, by `handle/slug`; a deck left out has none. */
  counts: ReadonlyMap<string, number> = new Map(),
): SourcedCitations => {
  const card = (deck: CitedDeck) => ({
    ...toCitationCard(deck, counts),
    source: deck,
  })
  const cites = shorten(read.cites)
  const citedBy = shorten(read.citedBy.decks)
  return {
    cites: { shown: cites.shown.map(card), more: cites.more },
    citedBy: {
      shown: citedBy.shown.map(card),
      more: Math.max(0, read.citedBy.total - citedBy.shown.length),
    },
  }
}
