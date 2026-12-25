'use client'

import type { HomeSlide } from '../src/site/home-slides'
import { AS_SMALL } from '../src/site/poster-shape'
import { CompactSlideCover } from './CompactSlideCover'

/**
 * How wide a cover of the list is at most (home-style.ts), for the browser to
 * choose its image by. On a phone it is no wider than the smaller one is for,
 * which it then takes at any density (F44-AC52).
 */
const SIZES = [
  '(min-width: 1680px) and (min-height: 481px) 232px',
  '(min-width: 1100px) and (min-height: 481px) min((100vw - 180px) / 4, 310px)',
  '(min-width: 761px) and (orientation: landscape) and (min-height: 481px) calc((100vw - 140px) / 3)',
  '(min-width: 530px) calc((100vw - 50px) / 2)',
  AS_SMALL,
].join(', ')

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
          cover: props.slide.cover,
          own: props.slide.ownCover,
          sizes: SIZES,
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
