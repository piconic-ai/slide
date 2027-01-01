import { LIST_COVER_SIZES } from '../src/site/slide-list-shape'
import type { ListedSlide } from '../src/site/listed-slide'
import type { Child } from '../types'
import { CompactSlideCover } from './CompactSlideCover'

/**
 * A slide in a list (DESIGN.md, "一覧"): its cover, and over it who spoke, or on
 * the page of its author where. At the right end of that line stands what else can
 * be done with it, if anything.
 */
export function SlideCard(props: {
  slide: ListedSlide
  /** Whether its cover is the first of the page, which waits for no other. */
  first?: boolean
  /** To be read in the reader's language, when its author allows it. */
  translation?: Readonly<{ handle: string; slug: string }>
  /** What it has to do with the slides that the list is about, under its cover. */
  note?: Child
  /** How wide its cover is, where that is not as in any other list. */
  sizes?: string
  children?: Child
}) {
  const slide = props.slide
  const under = props.slide.under
  return (
    <li
      className={
        props.note ? 'timeline-card-body citation-row' : 'timeline-card-body'
      }
      data-translation-handle={props.translation?.handle}
      data-translation-slug={props.translation?.slug}
    >
      <div className="slide-line">
        {under &&
          (under.href === null ? (
            <span className="slide-by">{under.name}</span>
          ) : (
            <a
              className="slide-by"
              href={under.href}
              data-own-words={under.original}
            >
              {under.name}
            </a>
          ))}
        {props.children}
      </div>
      <CompactSlideCover
        href={slide.href}
        name={slide.title}
        coverUrl={null}
        small={{
          speaker: slide.speaker,
          event: slide.event,
          author: slide.author,
          translated: slide.translated,
          cover: slide.cover,
          own: slide.ownCover,
          sizes: props.sizes ?? LIST_COVER_SIZES,
          colours: slide.colours,
          first: props.first,
        }}
        previewPages={slide.previewPages}
      />
      {props.note && <div className="citation-note">{props.note}</div>}
    </li>
  )
}
