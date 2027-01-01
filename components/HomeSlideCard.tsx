'use client'

import type { HomeSlide } from '../src/site/home-slides'
import { NEW_SLIDE_SIZES } from '../src/site/slide-list-shape'
import { CompactSlideCover } from './CompactSlideCover'

/** A slide as its cover and the name of who spoke (F44-AC42). */
export function HomeSlideCard(props: { slide: HomeSlide }) {
  // Whether its title is in another language than the reader's is for the client to see.
  const marked = props.slide.translationAllowed
  return (
    <div
      className="timeline-card-body"
      data-translation-handle={marked ? props.slide.handle : undefined}
      data-translation-slug={marked ? props.slide.slug : undefined}
    >
      <div className="slide-line">
        <a className="slide-by" href={props.slide.authorHref}>
          {props.slide.authorName}
        </a>
      </div>
      <CompactSlideCover
        href={props.slide.href}
        name={props.slide.name}
        coverUrl={null}
        small={{
          speaker: props.slide.speaker,
          event: props.slide.event,
          author: props.slide.author,
          translated: props.slide.translated,
          cover: props.slide.cover,
          own: props.slide.ownCover,
          sizes: NEW_SLIDE_SIZES,
          colours: props.slide.colours,
        }}
        previewPages={props.slide.previewPages}
      />
    </div>
  )
}
