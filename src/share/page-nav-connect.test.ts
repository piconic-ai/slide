import { afterEach, expect, test, vi } from 'vitest'
import { framePageNavigation } from './frame-page-navigation-client'
import type { PageNavState } from './page-nav'
import { connectPageNav, createPageNavHandle } from './page-nav-client'

vi.mock('./frame-page-navigation-client', () => ({
  framePageNavigation: vi.fn(),
}))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function view() {
  vi.useFakeTimers()
  vi.stubGlobal('window', { setTimeout, clearTimeout })
  const media = Object.assign(new EventTarget(), { matches: true })
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => media),
  )
  const track = {} as Element
  const observe = vi.fn()
  const disconnect = vi.fn()
  let measured!: (entries: { contentRect: { width: number } }[]) => void
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = observe
      disconnect = disconnect
      constructor(callback: typeof measured) {
        measured = callback
      }
    },
  )
  const viewer = Object.assign(new EventTarget(), {
    dataset: {
      currentSlide: '/@owner/talk/2',
      slideTotal: '5',
      stickyPages: '2,4',
    },
  })
  const postMessage = vi.fn()
  const frame = {
    src: 'https://frame.example/deck',
    dataset: {},
    contentWindow: { postMessage },
  }
  const navigation = { open: vi.fn(() => true), dispose: vi.fn() }
  vi.mocked(framePageNavigation).mockReturnValue(navigation)
  let state: PageNavState = { kind: 'hidden' }
  const sinks = {
    state: () => state,
    setState: vi.fn((next: PageNavState) => {
      state = next
    }),
    setNotePages: vi.fn(),
    setTrackWidth: vi.fn(),
    setCompact: vi.fn(),
    setPreview: vi.fn(),
  }
  const connection = connectPageNav(
    viewer,
    frame as unknown as HTMLIFrameElement,
    sinks,
    track,
  )
  return {
    measured,
    observe,
    disconnect,
    track,
    connection,
    viewer,
    media,
    postMessage,
    navigation,
    sinks,
  }
}

function pointer() {
  const captured = new Set<number>()
  return {
    currentTarget: {
      getBoundingClientRect: () => ({ left: 10, width: 100 }),
      setPointerCapture: (id: number) => captured.add(id),
      hasPointerCapture: (id: number) => captured.has(id),
    },
    isPrimary: true,
    button: 0,
    pointerId: 7,
    clientX: 35,
  }
}

test('Given a connected viewer, page reports and media changes update the initial signals', () => {
  const { viewer, media, sinks } = view()
  expect(sinks.state()).toEqual({ kind: 'seek', page: 2, total: 5 })
  expect(matchMedia).toHaveBeenCalledWith('(max-width: 760px)')
  expect(sinks.setCompact).toHaveBeenLastCalledWith(true)
  media.matches = false
  media.dispatchEvent(new Event('change'))
  expect(sinks.setCompact).toHaveBeenLastCalledWith(false)
  viewer.dataset.currentSlide = '/@owner/talk/3'
  viewer.dataset.slideTotal = ''
  viewer.dispatchEvent(new Event('viewer-page-changed'))
  expect(sinks.state()).toEqual({ kind: 'seek', page: 3, total: 5 })
  vi.advanceTimersByTime(400)
  expect(sinks.state()).toEqual({ kind: 'page', page: 3 })
})

test('Given a frame, turning sends the direction to its origin', () => {
  const { connection, postMessage } = view()
  for (const turn of ['previous', 'next'] as const) {
    connection.turn(turn)
    expect(postMessage).toHaveBeenLastCalledWith(
      { type: 'slide:turn', turn },
      'https://frame.example',
    )
  }
})

test('Given a slider, only the primary left drag captures, previews and opens the release page', () => {
  const { connection, navigation, sinks } = view()
  const event = pointer()
  sinks.setPreview.mockClear()
  connection.down({ ...event, isPrimary: false })
  connection.down({ ...event, button: 2 })
  expect(event.currentTarget.hasPointerCapture(7)).toBe(false)
  expect(sinks.setPreview).not.toHaveBeenCalled()
  connection.down(event)
  expect(event.currentTarget.hasPointerCapture(7)).toBe(true)
  expect(sinks.setPreview).toHaveBeenLastCalledWith(0.25)
  const other = { ...event, pointerId: 8, clientX: 60 }
  connection.move(other)
  connection.up(other)
  expect(sinks.setPreview).toHaveBeenCalledTimes(1)
  expect(navigation.open).not.toHaveBeenCalled()
  connection.move({ ...event, clientX: 60 })
  expect(sinks.setPreview).toHaveBeenLastCalledWith(0.5)
  connection.up({ ...event, clientX: 85 })
  expect(navigation.open).toHaveBeenCalledExactlyOnceWith(4, true)
  vi.advanceTimersByTime(799)
  expect(sinks.setPreview).toHaveBeenLastCalledWith(0.5)
  vi.advanceTimersByTime(1)
  expect(sinks.setPreview).toHaveBeenLastCalledWith(null)
})

test('Given a drag, cancellation clears the preview and subsequent movement is ignored', () => {
  const { connection, sinks, navigation } = view()
  const event = pointer()
  connection.down(event)
  connection.cancel()
  connection.move(event)
  expect(sinks.setPreview).toHaveBeenLastCalledWith(null)
  expect(navigation.open).not.toHaveBeenCalled()
})

test('Given a seekable page, only handled unmodified keys open a page and prevent default', () => {
  const { connection, navigation } = view()
  const key = {
    key: 'ArrowRight',
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    preventDefault: vi.fn(),
  }
  for (const change of [
    { key: 'Enter' },
    { altKey: true },
    { ctrlKey: true },
    { metaKey: true },
  ])
    connection.key({ ...key, ...change })
  expect(key.preventDefault).not.toHaveBeenCalled()
  expect(navigation.open).not.toHaveBeenCalled()
  connection.key(key)
  expect(key.preventDefault).toHaveBeenCalledOnce()
  expect(navigation.open).toHaveBeenCalledExactlyOnceWith(3, true)
})

test('Given pending grace and release timers, disposal stops timer and listener updates and releases the frame', () => {
  const { connection, navigation, viewer, media, sinks } = view()
  viewer.dataset.slideTotal = ''
  viewer.dispatchEvent(new Event('viewer-page-changed'))
  const event = pointer()
  connection.down(event)
  connection.up(event)
  connection.dispose()
  sinks.setState.mockClear()
  sinks.setCompact.mockClear()
  sinks.setPreview.mockClear()
  viewer.dispatchEvent(new Event('viewer-page-changed'))
  media.dispatchEvent(new Event('change'))
  vi.runAllTimers()
  expect(sinks.setState).not.toHaveBeenCalled()
  expect(sinks.setCompact).not.toHaveBeenCalled()
  expect(sinks.setPreview).not.toHaveBeenCalled()
  expect(navigation.dispose).toHaveBeenCalledOnce()
})

test('Given a handle not yet connected, When its handlers run, Then nothing happens; once connected they drive the row, and a second connection replaces the first', () => {
  const { track, viewer, navigation, sinks, postMessage } = view()
  const handle = createPageNavHandle()
  const idle = pointer()
  const click = {
    target: { dataset: { page: '2' } },
  } as unknown as MouseEvent
  handle.openNote(click)
  handle.previous()
  handle.next()
  handle.down(idle as unknown as PointerEvent)
  handle.move(idle as unknown as PointerEvent)
  handle.up(idle as unknown as PointerEvent)
  handle.cancel()
  handle.key({
    key: 'End',
    preventDefault: vi.fn(),
  } as unknown as KeyboardEvent)
  handle.dispose()
  expect(postMessage).not.toHaveBeenCalled()
  expect(navigation.open).not.toHaveBeenCalled()

  const frame = {
    src: 'https://frame.example/deck',
    dataset: {},
    contentWindow: { postMessage },
  }
  handle.connect(viewer, frame as unknown as HTMLIFrameElement, sinks, track)
  const opened = vi.fn()
  viewer.addEventListener('sticky-note-open', (event) =>
    opened((event as CustomEvent).detail),
  )
  handle.openNote(click)
  expect(opened).toHaveBeenCalledExactlyOnceWith({ page: 2 })
  expect(navigation.open).toHaveBeenCalledExactlyOnceWith(2, true)
  handle.next()
  expect(postMessage).toHaveBeenCalledWith(
    { type: 'slide:turn', turn: 'next' },
    'https://frame.example',
  )
  const drag = pointer()
  handle.down(drag as unknown as PointerEvent)
  handle.move(drag as unknown as PointerEvent)
  handle.up(drag as unknown as PointerEvent)
  handle.cancel()
  const preventDefault = vi.fn()
  handle.key({
    key: 'End',
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    preventDefault,
  } as unknown as KeyboardEvent)
  expect(navigation.open).toHaveBeenCalledWith(5, true)
  expect(preventDefault).toHaveBeenCalled()
  handle.connect(viewer, frame as unknown as HTMLIFrameElement, sinks, track)
  expect(navigation.dispose).toHaveBeenCalledTimes(1)
  handle.dispose()
  expect(navigation.dispose).toHaveBeenCalledTimes(2)
})

test('Given stored note pages, changes to the dataset and observed track reach the row until disposal', () => {
  const { viewer, connection, measured, observe, disconnect, track, sinks } =
    view()
  expect(sinks.setNotePages).toHaveBeenLastCalledWith([2, 4])
  viewer.dataset.stickyPages = ''
  viewer.dispatchEvent(new Event('viewer-sticky-pages-changed'))
  expect(sinks.setNotePages).toHaveBeenLastCalledWith([])
  expect(observe).toHaveBeenCalledExactlyOnceWith(track)
  measured([{ contentRect: { width: 201 } }])
  expect(sinks.setTrackWidth).toHaveBeenCalledExactlyOnceWith(201)
  connection.dispose()
  expect(disconnect).toHaveBeenCalledOnce()
  viewer.dispatchEvent(new Event('viewer-sticky-pages-changed'))
  expect(sinks.setNotePages).toHaveBeenCalledTimes(2)
})
