import { smallCoverSources } from '../src/covers/small-cover-path'
import type { Poster as Gathered } from '../src/site/home-posters'
import { coverSizes, posterSize, widthDigits } from '../src/site/poster-shape'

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
}) {
  const poster = props.poster
  const slides = poster.slides
  return (
    <section className="poster">
      <h2 className="poster-name" {...widthDigits(poster.width)}>
        <a href={poster.href}>
          <span>{poster.title}</span>
        </a>
      </h2>
      <ul className="poster-slides" data-size={posterSize(slides.length)}>
        {slides.map((slide) => (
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
                    {...smallCoverSources(slide.cover)}
                    sizes={coverSizes(slides.length, props.first)}
                    alt=""
                    loading="lazy"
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
