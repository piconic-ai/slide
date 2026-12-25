'use client'

import { createMemo, createSignal, onCleanup } from '@barefootjs/client'
import { smallCoverSources, type CoverOf } from '../src/covers/small-cover-path'
import type { SlideColours } from '../src/decks/slide-colours'
import type { CoverLoading } from '../src/site/home-timeline'

interface CompactSlideCoverProps {
  /** How the cover is read; lazily unless told otherwise. */
  loading?: CoverLoading
  href: string
  name: string
  coverUrl: string | null
  /** In a list of the new look: a small cover, and the colours of the slide. */
  small?: Readonly<{
    cover: CoverOf | null
    /** Whether it is a picture of the author's own, and not of the slide. */
    own: boolean
    sizes: string
    colours: SlideColours
  }>
  previewPages?: readonly string[]
}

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
          alt=""
          loading={
            props.loading === 'first' || props.loading === 'eager'
              ? 'eager'
              : 'lazy'
          }
          // The JSX types lack fetchpriority; the attribute reaches the HTML.
          {...{ fetchpriority: props.loading === 'first' ? 'high' : undefined }}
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
    </a>
  )
}
