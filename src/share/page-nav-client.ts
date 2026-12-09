import { parseStickyPages } from '../sticky-notes/sticky-page-data'
import { framePageNavigation } from './frame-page-navigation-client'
import {
  fractionOfPointer,
  pageOfSlidePath,
  type PageNavState,
} from './page-nav'
import { createPageNavController } from './page-nav-controller'

/** The viewer's request that the slides turn one page (see TURN_MESSAGE in src/pages/script.ts, which the test keeps in step). */
export const TURN_TYPE = 'slide:turn'

type TurnFrame = {
  src: string
  dataset: { origin?: string }
  contentWindow: Pick<Window, 'postMessage'> | null
}

export function turnFrame(frame: TurnFrame, turn: 'previous' | 'next') {
  frame.contentWindow?.postMessage(
    { type: TURN_TYPE, turn },
    new URL(frame.dataset.origin ?? frame.src).origin,
  )
}

interface TrackPointer {
  currentTarget: {
    getBoundingClientRect(): { left: number; width: number }
    setPointerCapture(id: number): void
    hasPointerCapture(id: number): boolean
  }
  pointerId: number
  isPrimary: boolean
  button: number
  clientX: number
}

function fraction(event: TrackPointer) {
  const { left, width } = event.currentTarget.getBoundingClientRect()
  return fractionOfPointer(event.clientX, left, width)
}

interface PageNavSinks {
  setNotePages(pages: number[]): void
  setTrackWidth(width: number): void
  state(): PageNavState
  setState(state: PageNavState): void
  setPreview(fraction: number | null): void
  setCompact(compact: boolean): void
}

export function connectPageNav(
  viewer: Pick<HTMLElement, 'dataset' | 'addEventListener' | 'dispatchEvent'>,
  frame: HTMLIFrameElement,
  sinks: PageNavSinks,
  track: Element,
) {
  const navigation = framePageNavigation(frame)
  const controller = createPageNavController<number>({
    ...sinks,
    read: () => ({
      page: pageOfSlidePath(viewer.dataset.currentSlide),
      total: viewer.dataset.slideTotal,
    }),
    open: (page) => navigation.open(page, true),
    schedule: (callback, delay) => window.setTimeout(callback, delay),
    cancel: (timer) => window.clearTimeout(timer),
  })
  const listeners = new AbortController()
  const options = { signal: listeners.signal }
  const media = matchMedia('(max-width: 760px)')
  const resize = () => sinks.setCompact(media.matches)
  viewer.addEventListener('viewer-page-changed', controller.update, options)
  const readPages = () =>
    sinks.setNotePages(parseStickyPages(viewer.dataset.stickyPages))
  viewer.addEventListener('viewer-sticky-pages-changed', readPages, options)
  readPages()
  const observer = new ResizeObserver(([entry]) =>
    sinks.setTrackWidth(entry.contentRect.width),
  )
  observer.observe(track)
  media.addEventListener('change', resize, options)
  resize()
  controller.update()

  return {
    openNote(page: number) {
      navigation.open(page, true)
      viewer.dispatchEvent(
        new CustomEvent('sticky-note-open', { detail: { page } }),
      )
    },
    turn(direction: 'previous' | 'next') {
      turnFrame(frame, direction)
    },
    down(event: TrackPointer) {
      if (!event.isPrimary || event.button !== 0) return
      event.currentTarget.setPointerCapture(event.pointerId)
      controller.down(fraction(event))
    },
    move(event: TrackPointer) {
      if (event.currentTarget.hasPointerCapture(event.pointerId))
        controller.move(fraction(event))
    },
    up(event: TrackPointer) {
      if (event.currentTarget.hasPointerCapture(event.pointerId))
        controller.up(fraction(event))
    },
    cancel: controller.cancel,
    key(
      event: Pick<
        KeyboardEvent,
        'key' | 'altKey' | 'ctrlKey' | 'metaKey' | 'preventDefault'
      >,
    ) {
      if (controller.key(event.key, event)) event.preventDefault()
    },
    dispose() {
      observer.disconnect()
      listeners.abort()
      controller.dispose()
      navigation.dispose()
    },
  }
}

type SliderPointerEvent = PointerEvent & { currentTarget: HTMLDivElement }

/**
 * The row's handlers as stable functions the component can hand to its
 * elements directly. They do nothing until `connect` finds the viewer and its
 * frame (a viewer without a frame has no row to drive).
 */
export function createPageNavHandle() {
  let connection: ReturnType<typeof connectPageNav> | undefined
  return {
    connect(
      viewer: Pick<
        HTMLElement,
        'dataset' | 'addEventListener' | 'dispatchEvent'
      >,
      frame: HTMLIFrameElement,
      sinks: PageNavSinks,
      track: Element,
    ) {
      connection?.dispose()
      connection = connectPageNav(viewer, frame, sinks, track)
    },
    openNote: (event: MouseEvent) =>
      connection?.openNote(
        Number((event.target as HTMLButtonElement).dataset.page),
      ),
    previous: () => connection?.turn('previous'),
    next: () => connection?.turn('next'),
    down: (event: PointerEvent) =>
      connection?.down(event as SliderPointerEvent),
    move: (event: PointerEvent) =>
      connection?.move(event as SliderPointerEvent),
    up: (event: PointerEvent) => connection?.up(event as SliderPointerEvent),
    cancel: () => connection?.cancel(),
    key: (event: KeyboardEvent) => connection?.key(event),
    dispose: () => {
      connection?.dispose()
      connection = undefined
    },
  }
}
