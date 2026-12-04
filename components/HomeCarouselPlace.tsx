'use client'

import type { HomeDiscover } from '../src/site/home-discover'
import type { CarouselKind, CarouselPlace } from '../src/site/home-timeline'
import type { Lang } from '../src/site/i18n'
import { HomeCarousel } from './HomeCarousel'

interface HomeCarouselPlaceProps {
  lang: Lang
  kind: CarouselKind
  /** Its carousel, or an empty place of the carousel's height; never 'none'. */
  place: CarouselPlace
  discover?: HomeDiscover
  onFollowChange?: () => void
}

/**
 * A carousel's place among the first slides of "all" (F44-AC15): empty
 * and as tall as the carousel while the carousel data is on its way, so
 * nothing below moves when it comes (F44-AC36), then the carousel.
 */
export function HomeCarouselPlace(props: HomeCarouselPlaceProps) {
  return (
    <li
      className={`timeline-carousel timeline-carousel-${props.kind}${props.place === 'held' ? ' timeline-carousel-held' : ''}`}
      aria-hidden={props.place === 'held' ? 'true' : undefined}
    >
      {props.place === 'shown' ? (
        <HomeCarousel
          lang={props.lang}
          kind={props.kind}
          discover={props.discover}
          onFollowChange={props.onFollowChange}
        />
      ) : null}
    </li>
  )
}
