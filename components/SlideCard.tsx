import { LIST_COVER_SIZES } from '../src/site/slide-list-shape'
import type { ListedSlide } from '../src/site/listed-slide'
import type { Child } from '../types'
import { CompactSlideCover } from './CompactSlideCover'

/**
 * A slide in a list (DESIGN.md, "一覧"): its cover, and under it who spoke, or on
 * the page of its author where. At the right end of that line stands what else can
 * be done with it, if anything.
 */
export function SlideCard(props: {
  slide: ListedSlide
  /** Whether its cover is the first of the page, which waits for no other. */
  first?: boolean
  /** To be read in the reader's language, when its author allows it. */
  translation?: Readonly<{ handle: string; slug: string }>
  children?: Child
}) {
  const slide = props.slide
  const under = props.slide.under
  return (
    <li
      className="timeline-card-body"
      data-translation-handle={props.translation?.handle}
      data-translation-slug={props.translation?.slug}
    >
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
          sizes: LIST_COVER_SIZES,
          colours: slide.colours,
          first: props.first,
        }}
        previewPages={slide.previewPages}
      />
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
    </li>
  )
}
