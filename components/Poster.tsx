import { smallCoverSources } from '../src/covers/small-cover-path'
import { FACE_SHOWN, faceSources } from '../src/profile/face-size'
import type { Poster as Gathered } from '../src/site/home-posters'
import { nameDigits } from '../src/site/name-digits'
import type { Child } from '../types'
import {
  coversAtOnce,
  coverSizes,
  posterSize,
  type PosterPlace,
} from '../src/site/poster-shape'

/**
 * A gathering as its name and the covers of everyone's slides (F44-AC62). The
 * name is as wide as the covers under it, by a width the service worked out, so
 * that nothing moves once the page is shown (F44-AC41, F44-AC48). A slide shows
 * its colours only while it is looked at (F52-AC17, F52-AC18), and never grows.
 */
export function Poster(props: {
  poster: Gathered
  place: PosterPlace
  /** What its slides are, where the name alone does not say it. */
  label?: string
  /** The same with the name that it has itself, where it is shown another (F50-AC313). */
  ownLabel?: string
  /** What else can be done, at the end of the line of the name. */
  children?: Child
}) {
  const poster = props.poster
  const slides = poster.slides
  const sizes = coverSizes(slides.length, props.place)
  const atOnce = coversAtOnce(props.place)
  return (
    <section
      className="poster"
      aria-label={props.label}
      data-own-label={props.ownLabel}
    >
      <h2
        className="poster-name"
        {...nameDigits({ text: poster.title, original: poster.original })}
      >
        <a href={poster.href}>
          <span data-own-words={poster.original}>{poster.title}</span>
        </a>
      </h2>
      {props.children}
      <ul
        className="poster-slides slide-row"
        data-size={posterSize(slides.length)}
      >
        {slides.map((slide, n) => (
          <li key={slide.href}>
            <a
              className="slide"
              href={slide.href}
              aria-label={slide.title}
              data-colours={slide.colours}
              data-speaker={slide.speaker ?? undefined}
              data-event={slide.event ?? undefined}
              data-translated={slide.translated}
            >
              <span
                className="slide-face"
                data-hold-name={slide.cover ? '' : undefined}
              >
                <span className="slide-title" aria-hidden="true">
                  {slide.title}
                </span>
                {slide.cover && (
                  <img
                    data-cover=""
                    data-own={slide.ownCover ? '' : undefined}
                    {...smallCoverSources(slide.cover, sizes)}
                    alt={slide.title}
                    aria-hidden="true"
                    loading={n < atOnce ? undefined : 'lazy'}
                    decoding="async"
                    referrerpolicy="no-referrer"
                  />
                )}
              </span>
              {slide.author && (
                <span className="cover-name" aria-hidden="true">
                  {slide.speaker}
                </span>
              )}
              {slide.author && (
                <span
                  className="cover-author"
                  data-initial={slide.author.initial}
                  aria-hidden="true"
                >
                  {slide.author.avatarUrl && (
                    <img
                      data-cover=""
                      {...faceSources(
                        slide.author.avatarUrl,
                        FACE_SHOWN.posterCover,
                        FACE_SHOWN.cover,
                      )}
                      alt=""
                      loading="lazy"
                      referrerpolicy="no-referrer"
                    />
                  )}
                </span>
              )}
            </a>
          </li>
        ))}
      </ul>
    </section>
  )
}
