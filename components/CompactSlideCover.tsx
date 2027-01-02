'use client'

import { createMemo, createSignal, onCleanup } from '@barefootjs/client'
import { smallCoverSources, type CoverOf } from '../src/covers/small-cover-path'
import type { SlideColours } from '../src/decks/slide-colours'
import { FACE_SHOWN, faceSources } from '../src/profile/face-size'
import type { CoverAuthor } from '../src/site/shown-slide'

interface CompactSlideCoverProps {
  href: string
  name: string
  coverUrl: string | null
  /** In a list of the new look: a small cover, and the colours of the slide. */
  small?: Readonly<{
    /** What the page of the slide begins with, for the way there (F53-AC21). */
    speaker: string | null
    event: string | null
    /** Whose face stands on it; left out where the list says elsewhere whose it is. */
    author?: CoverAuthor
    /** Its title in the reader's language, where one is kept (F53-AC18). */
    translated?: string
    cover: CoverOf | null
    /** Whether it is a picture of the author's own, and not of the slide. */
    own: boolean
    sizes: string
    colours: SlideColours
    /** The first of its page, which most of a phone's screen waits for. */
    first?: boolean
  }>
  previewPages?: readonly string[]
}

/** When a cover is asked for. BarefootJS's types leave `fetchpriority` out. */
const ONCE_SEEN = { loading: 'lazy' } as const
const AT_ONCE = { fetchpriority: 'high' }

/** A cover that previews pages on hover and links to the viewer. */
export function CompactSlideCover(props: CompactSlideCoverProps) {
  const [visible, setVisible] = createSignal(false)
  let preview: HTMLImageElement
  let wanted: string | undefined

  function clear() {
    wanted = undefined
    setVisible(false)
    preview?.removeAttribute('src')
    window.removeEventListener('blur', clear)
  }

  function moved(event: PointerEvent) {
    if (event.pointerType !== 'mouse' || !props.previewPages?.length) return
    const bounds = (
      event.currentTarget as HTMLAnchorElement
    ).getBoundingClientRect()
    const index = Math.floor(
      ((event.clientX - bounds.left) / bounds.width) *
        (props.previewPages.length + 1),
    )
    const next = props.previewPages[index - 1]
    if (next === wanted) return
    if (!next) return clear()
    wanted = next
    setVisible(false)
    window.addEventListener('blur', clear)
    preview.src = next
  }

  function loaded() {
    if (wanted && preview.currentSrc === new URL(wanted, document.baseURI).href)
      setVisible(preview.naturalWidth > 0)
  }

  onCleanup(clear)
  // A list read again may bring another version of the slide to the same card.
  const sources = createMemo(() =>
    props.small?.cover
      ? smallCoverSources(props.small.cover, props.small.sizes)
      : {
          src: props.coverUrl ?? undefined,
          srcset: undefined,
          sizes: undefined,
        },
  )
  return (
    <a
      className={
        props.small
          ? 'card-cover compact-slide slide'
          : 'card-cover compact-slide'
      }
      data-colours={props.small?.colours}
      data-speaker={props.small?.speaker ?? undefined}
      data-event={props.small?.event ?? undefined}
      data-translated={props.small?.translated}
      href={props.href}
      aria-label={props.name}
      onPointerMove={moved}
      onPointerLeave={clear}
    >
      <span
        className="deck-cover"
        data-hold-name={sources().src ? '' : undefined}
      >
        <span className="deck-cover-name" aria-hidden="true">
          {props.name}
        </span>
        <img
          data-cover
          src={sources().src}
          srcset={sources().srcset}
          sizes={sources().sizes}
          data-own={props.small?.own ? '' : undefined}
          hidden={!sources().src}
          alt={props.name}
          aria-hidden="true"
          {...(props.small?.first ? AT_ONCE : ONCE_SEEN)}
          referrerpolicy="no-referrer"
        />
        <img
          data-preview-image
          ref={(el: HTMLImageElement) => {
            preview = el
          }}
          hidden={!visible()}
          onLoad={loaded}
          alt=""
        />
      </span>
      {props.small?.author && (
        <span
          className="cover-author"
          data-initial={props.small.author.initial}
          aria-hidden="true"
        >
          {props.small.author.avatarUrl && (
            <img
              data-cover=""
              {...faceSources(props.small.author.avatarUrl, FACE_SHOWN.cover)}
              alt=""
              loading="lazy"
              referrerpolicy="no-referrer"
            />
          )}
        </span>
      )}
    </a>
  )
}
