'use client'

import type { HomeSlide } from '../src/site/home-slides'
import { NEW_SLIDE_SIZES } from '../src/site/slide-list-shape'
import { CompactSlideCover } from './CompactSlideCover'

/** A slide as its cover and the name of who spoke (F44-AC42). */
export function HomeSlideCard(props: { slide: HomeSlide; first: boolean }) {
  // The client checks the reader's language before it holds a card that came later.
  const marked = props.slide.translationAllowed
  return (
    <div
      className="timeline-card-body"
      data-translation-handle={marked ? props.slide.handle : undefined}
      data-translation-slug={marked ? props.slide.slug : undefined}
      data-translation-hold={marked && props.first ? '' : undefined}
    >
      <CompactSlideCover
        href={props.slide.href}
        name={props.slide.name}
        coverUrl={null}
        small={{
          speaker: props.slide.speaker,
          event: props.slide.event,
          translated: props.slide.translated,
          cover: props.slide.cover,
          own: props.slide.ownCover,
          sizes: NEW_SLIDE_SIZES,
          colours: props.slide.colours,
        }}
        previewPages={props.slide.previewPages}
      />
      <a className="slide-by" href={props.slide.authorHref}>
        {props.slide.authorName}
      </a>
    </div>
  )
}
