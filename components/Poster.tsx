import { smallCoverSources } from '../src/covers/small-cover-path'
import type { Poster as Gathered } from '../src/site/home-posters'
import {
  coversAtOnce,
  coverSizes,
  posterSize,
  widthDigits,
} from '../src/site/poster-shape'

/**
 * A gathering as its name and the covers of everyone's slides (F44-AC37). The
 * name is as wide as the covers under it, by a width the service worked out, so
 * that nothing moves once the page is shown (F44-AC41, F44-AC48). A slide shows
 * its colours only while it is touched, and never grows (F44-AC47).
 */
export function Poster(props: {
  poster: Gathered
  /** Whether it is the newest, which is as wide as the page (F44-AC40). */
  first: boolean
  /** What its slides are, where the name alone does not say it. */
  label?: string
}) {
  const poster = props.poster
  const slides = poster.slides
  const sizes = coverSizes(slides.length, props.first)
  const atOnce = coversAtOnce(slides.length, props.first)
  return (
    <section className="poster" aria-label={props.label}>
      <h2 className="poster-name" {...widthDigits(poster.width)}>
        <a href={poster.href}>
          <span>{poster.title}</span>
        </a>
      </h2>
      <ul className="poster-slides" data-size={posterSize(slides.length)}>
        {slides.map((slide, n) => (
          <li key={slide.href}>
            <a
              className="slide"
              href={slide.href}
              aria-label={slide.title}
              data-colours={slide.colours}
            >
              <span className="slide-face">
                <span className="slide-title" aria-hidden="true">
                  {slide.title}
                </span>
                {slide.cover && (
                  <img
                    data-cover=""
                    {...smallCoverSources(slide.cover, sizes)}
                    alt=""
                    loading={n < atOnce ? undefined : 'lazy'}
                    decoding="async"
                    referrerpolicy="no-referrer"
                  />
                )}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  )
}
