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
  fractionOfPointer,
  pageNavLabel,
  pageNavLabelChars,
  pageOfSlidePath,
  seekFraction,
  type PageNavState,
} from '../src/share/page-nav'

import { createPageNavController } from '../src/share/page-nav-controller'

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
  let controller: ReturnType<typeof createPageNavController> | undefined
  const mount = (row: HTMLElement) => {
    const viewer = row.closest<HTMLElement>('.viewer')
    frame =
      viewer?.querySelector<HTMLIFrameElement>('iframe#deck[data-share]') ??
      null
    if (!viewer || !frame) return
    navigation = framePageNavigation(frame)
    listeners = new AbortController()
    const options = { signal: listeners.signal }
    controller = createPageNavController({
      read: () => ({
        page: pageOfSlidePath(viewer.dataset.currentSlide),
        total: viewer.dataset.slideTotal,
      }),
      state,
      setState,
      setPreview,
      open: (page) => navigation?.open(page, true),
      schedule: (callback, delay) => window.setTimeout(callback, delay),
      cancel: (timer: number | undefined) => window.clearTimeout(timer),
    })
    const media = matchMedia('(max-width: 760px)')
    const resize = () => setCompact(media.matches)
    viewer.addEventListener('viewer-page-changed', controller.update, options)
    media.addEventListener('change', resize, options)
    resize()
    controller.update()
  }
  onCleanup(() => {
    listeners?.abort()
    controller?.dispose()
    navigation?.dispose()
  })
  const turn = (direction: 'previous' | 'next') => {
    if (frame) turnFrame(frame, direction)
  }
  const fraction = (event: PointerEvent, track: HTMLElement) => {
    const { left, width } = track.getBoundingClientRect()
    return fractionOfPointer(event.clientX, left, width)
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
    controller?.down(fraction(event, track))
  }
  const move = (event: PointerEvent) => {
    const track = event.currentTarget
    if (
      track instanceof HTMLElement &&
      track.hasPointerCapture(event.pointerId)
    )
      controller?.move(fraction(event, track))
  }
  const up = (event: PointerEvent) => {
    const track = event.currentTarget
    if (
      !(track instanceof HTMLElement) ||
      !track.hasPointerCapture(event.pointerId)
    )
      return
    controller?.up(fraction(event, track))
  }
  const cancel = () => controller?.cancel()
  const key = (event: KeyboardEvent) => {
    if (controller?.key(event.key, event)) event.preventDefault()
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
