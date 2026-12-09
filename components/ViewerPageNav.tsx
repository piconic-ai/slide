'use client'

import {
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
} from '@barefootjs/client'
import { framePageNavigation } from '../src/share/frame-page-navigation-client'
import { turnFrame } from '../src/share/page-nav-client'
import {
  holdTotal,
  pageAtFraction,
  pageNavLabel,
  pageNavLabelChars,
  pageNavState,
  pageOfSlidePath,
  seekFraction,
  seekKeyTarget,
  type PageNavState,
} from '../src/share/page-nav'

/** How long a slide's missing total is held back while it swaps pages. */
const TOTAL_GRACE_MS = 400
/** How long a released thumb waits for the slide to report its page. */
const RELEASE_MS = 800

export function ViewerPageNav(props: {
  previousLabel: string
  nextLabel: string
  seekLabel: string
}) {
  const [state, setState] = createSignal<PageNavState>({ kind: 'hidden' })
  const [compact, setCompact] = createSignal(false)
  const [preview, setPreview] = createSignal<number | null>(null)
  // Separate memos: the slider is kept (and its focus with it) while only
  // the page changes.
  const seekable = createMemo(() => state().kind === 'seek')
  const seekTotal = createMemo(() => {
    const current = state()
    return current.kind === 'seek' ? current.total : 0
  })
  const seekPage = createMemo(() => {
    const current = state()
    return current.kind === 'seek' ? current.page : 0
  })
  const progress = createMemo(() => preview() ?? seekFraction(state()))
  // The page's CSP refuses a style attribute, so the position goes through
  // the CSSOM as a custom property.
  let dragging = false
  let release: ReturnType<typeof setTimeout> | undefined
  let slider: HTMLElement | undefined
  let label: HTMLElement | undefined
  createEffect(() => {
    const chars = String(pageNavLabelChars(state(), compact()))
    label?.style.setProperty('--label-chars', chars)
  })
  createEffect(() => {
    const position = String(progress())
    slider?.style.setProperty('--seek', position)
  })
  let frame: HTMLIFrameElement | null = null
  let navigation: ReturnType<typeof framePageNavigation> | undefined
  let listeners: AbortController | undefined
  const mount = (row: HTMLElement) => {
    const viewer = row.closest<HTMLElement>('.viewer')
    frame =
      viewer?.querySelector<HTMLIFrameElement>('iframe#deck[data-share]') ??
      null
    if (!viewer || !frame) return
    navigation = framePageNavigation(frame)
    listeners = new AbortController()
    const options = { signal: listeners.signal }
    let settle: ReturnType<typeof setTimeout> | undefined
    options.signal.addEventListener('abort', () => clearTimeout(settle))
    const update = () => {
      const next = pageNavState(
        pageOfSlidePath(viewer.dataset.currentSlide),
        viewer.dataset.slideTotal,
      )
      clearTimeout(settle)
      const shown = holdTotal(state(), next)
      setState(shown)
      // A total that stays missing is believed after a moment.
      if (shown !== next)
        settle = setTimeout(() => setState(next), TOTAL_GRACE_MS)
      // A drag in progress keeps its own position; a released one gives way
      // to the page the slide reports.
      if (!dragging) setPreview(null)
    }
    const media = matchMedia('(max-width: 760px)')
    const resize = () => setCompact(media.matches)
    viewer.addEventListener('viewer-page-changed', update, options)
    media.addEventListener('change', resize, options)
    resize()
    update()
  }
  onCleanup(() => {
    listeners?.abort()
    clearTimeout(release)
    navigation?.dispose()
  })
  const turn = (direction: 'previous' | 'next') => {
    if (frame) turnFrame(frame, direction)
  }
  const fraction = (event: PointerEvent, track: HTMLElement) => {
    const { left, width } = track.getBoundingClientRect()
    if (width <= 0) return 0
    return Math.max(0, Math.min(1, (event.clientX - left) / width))
  }
  const down = (event: PointerEvent) => {
    const track = event.currentTarget
    if (
      !(track instanceof HTMLElement) ||
      !event.isPrimary ||
      event.button !== 0
    )
      return
    track.setPointerCapture(event.pointerId)
    dragging = true
    clearTimeout(release)
    setPreview(fraction(event, track))
  }
  const move = (event: PointerEvent) => {
    const track = event.currentTarget
    if (
      track instanceof HTMLElement &&
      track.hasPointerCapture(event.pointerId)
    )
      setPreview(fraction(event, track))
  }
  const up = (event: PointerEvent) => {
    const track = event.currentTarget
    if (
      !(track instanceof HTMLElement) ||
      !track.hasPointerCapture(event.pointerId)
    )
      return
    dragging = false
    if (!seekable()) return setPreview(null)
    navigation?.open(pageAtFraction(fraction(event, track), seekTotal()), true)
    // The thumb stays where it was let go until the slide reports the page
    // (or a moment passes, if it never does).
    release = setTimeout(() => setPreview(null), RELEASE_MS)
  }
  const cancel = () => {
    dragging = false
    setPreview(null)
  }
  const key = (event: KeyboardEvent) => {
    if (!seekable() || event.altKey || event.ctrlKey || event.metaKey) return
    const target = seekKeyTarget(event.key, seekPage(), seekTotal())
    if (target === null) return
    event.preventDefault()
    navigation?.open(target, true)
  }
  return (
    <div className="viewer-page-controls" ref={mount}>
      <button
        type="button"
        aria-label={props.previousLabel}
        onClick={() => turn('previous')}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24">
          <path d="m15 5-7 7 7 7" />
        </svg>
      </button>
      <button
        type="button"
        aria-label={props.nextLabel}
        onClick={() => turn('next')}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24">
          <path d="m9 5 7 7-7 7" />
        </svg>
      </button>
      <div className="viewer-seek-space">
        <div
          className="viewer-seek"
          role="slider"
          tabindex={0}
          hidden={!seekable()}
          ref={(element: HTMLElement) => {
            slider = element
          }}
          aria-label={props.seekLabel}
          aria-valuemin={1}
          aria-valuemax={seekTotal()}
          aria-valuenow={seekPage()}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={cancel}
          onKeyDown={key}
        >
          <span className="viewer-seek-line">
            <span className="viewer-seek-fill" />
          </span>
        </div>
      </div>
      <span
        className="viewer-page-label"
        ref={(element: HTMLElement) => {
          label = element
        }}
      >
        {pageNavLabel(state(), compact())}
      </span>
    </div>
  )
}
