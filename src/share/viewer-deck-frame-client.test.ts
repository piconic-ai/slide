import { afterEach, expect, test, vi } from 'vitest'
import { watchViewerDeck } from './viewer-deck-frame-client'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function viewer(
  started = true,
  src = 'https://version.example/',
  focused = false,
) {
  const service = 'https://slide.example'
  const window = new EventTarget()
  const body = {}
  vi.stubGlobal('window', window)
  const document = { body, activeElement: focused ? {} : body }
  vi.stubGlobal('document', document)
  const assign = vi.fn()
  vi.stubGlobal('location', { origin: service, assign })
  let stage: 'deck' | 'service' | 'empty' = started ? 'deck' : 'empty'
  const replace = vi.fn()
  const keys = vi.fn()
  const target = {
    focus: keys,
    get location() {
      if (stage === 'deck')
        throw new DOMException('Cross-origin', 'SecurityError')
      return {
        href: stage === 'service' ? service + '/@reader/next' : 'about:blank',
        replace,
      }
    },
  }
  const frame = Object.assign(new EventTarget(), {
    src,
    isConnected: true,
    contentWindow: target,
    focus: vi.fn(() => {
      document.activeElement = frame
    }),
    hasAttribute: (key: string) => key === 'src' && Boolean(src),
    setAttribute: vi.fn(),
    removeAttribute: vi.fn(),
  })
  const stop = watchViewerDeck(frame as unknown as HTMLIFrameElement)
  const message = (overrides = {}) =>
    window.dispatchEvent(
      Object.assign(new Event('message'), {
        origin: service,
        source: target,
        data: { type: 'slide:open', path: '/@reader/next/4' },
        ...overrides,
      }),
    )
  const place = (next: typeof stage) => {
    stage = next
    frame.dispatchEvent(new Event('load'))
  }
  const goTo = (element: object) => (document.activeElement = element)
  return { window, frame, assign, replace, keys, message, place, goTo, stop }
}

test('Given two frames and a reader who focused another control, only the displayed deck can forward its share link', () => {
  const v = viewer(true, undefined, true)
  expect(v.frame.focus).not.toHaveBeenCalled()
  v.place('service')
  v.message({ source: {} })
  v.message({ origin: 'https://version.example' })
  v.message({ data: { type: 'slide:open', path: '/help' } })
  expect(v.assign).not.toHaveBeenCalled()
  v.message()
  expect(v.assign.mock.calls).toEqual([['/@reader/next/4']])
  v.message()
  v.message()
  expect(v.assign).toHaveBeenCalledOnce()
  expect(v.replace).toHaveBeenCalledOnce()
})

test('F03-AC275: Given nobody has gone to a control, When the viewer opens, Then the slides have the focus with no outline until it leaves them', () => {
  const v = viewer()
  expect(v.frame.focus).toHaveBeenCalledOnce()
  expect(v.frame.setAttribute).toHaveBeenCalledWith('data-focused-first', '')
  expect(v.frame.removeAttribute).not.toHaveBeenCalled()
  v.frame.dispatchEvent(new Event('blur'))
  expect(v.frame.removeAttribute).toHaveBeenCalledWith('data-focused-first')
  const other = viewer(true, undefined, true)
  expect(other.frame.setAttribute).not.toHaveBeenCalled()
})

test('F03-AC275: Given slides that come after the viewer gave their frame the focus, When they say something or are there, Then they get the keys once, unless the reader has gone to something else', () => {
  const slides = { origin: 'https://version.example', data: { type: 'slide' } }
  const v = viewer(false)
  v.message({ ...slides, source: {} })
  // From a page of the service that stands in the frame for a moment.
  v.message()
  v.place('service')
  expect(v.keys).not.toHaveBeenCalled()
  v.message(slides)
  expect(v.keys).toHaveBeenCalledOnce()
  // One may be writing in a page that stands in them by now.
  v.message(slides)
  v.place('deck')
  expect(v.keys).toHaveBeenCalledOnce()

  const silent = viewer(false)
  silent.place('deck')
  silent.place('deck')
  expect(silent.keys).toHaveBeenCalledOnce()
  // They are put in place again when the reader comes back to them.
  silent.place('service')
  silent.window.dispatchEvent(new Event('pageshow'))
  silent.place('deck')
  expect(silent.keys).toHaveBeenCalledTimes(2)

  const elsewhere = viewer(false)
  elsewhere.goTo({})
  elsewhere.message(slides)
  elsewhere.place('deck')
  expect(elsewhere.keys).not.toHaveBeenCalled()
})

test('F03-AC275: Given slides that have the keys, When the browser hands them back to the page, Then the slides get them anew, unless that was on the way to something else', () => {
  vi.useFakeTimers()
  const v = viewer()
  v.place('deck')
  expect(v.keys).toHaveBeenCalledOnce()
  const handBack = () => v.window.dispatchEvent(new Event('focus'))
  handBack()
  vi.runAllTimers()
  expect(v.keys).toHaveBeenCalledTimes(2)
  // The page is told the same before a press has moved the focus.
  handBack()
  v.goTo({})
  vi.runAllTimers()
  expect(v.keys).toHaveBeenCalledTimes(2)
  v.goTo(v.frame)
  handBack()
  v.stop()
  vi.runAllTimers()
  expect(v.keys).toHaveBeenCalledTimes(2)
})

test('Given the iframe loads after mount, leaving or disposing the viewer prevents the old frame from navigating it', () => {
  const v = viewer(false)
  expect(v.frame.focus).toHaveBeenCalledOnce()
  v.place('deck')
  v.window.dispatchEvent(new Event('pagehide'))
  v.place('service')
  v.message()
  expect(v.assign).not.toHaveBeenCalled()
  v.window.dispatchEvent(new Event('pageshow'))
  expect(v.replace).toHaveBeenCalledWith(v.frame.src)
  v.place('deck')
  v.stop()
  v.message()
  expect(v.assign).not.toHaveBeenCalled()
})

test('Given a private frame launched by POST, restoring the view never reuses its form or substitutes a source', () => {
  const v = viewer(false, '')
  v.place('service')
  v.window.dispatchEvent(new Event('pageshow'))
  v.message()
  expect(v.replace).not.toHaveBeenCalled()
  expect(v.assign).not.toHaveBeenCalled()
})

test('Given a frame restored to the viewer’s address, When the page shows and the frame then forwards its link, Then the deck’s address is put in place once, and again on the next page show', () => {
  const v = viewer(false)
  v.place('service')
  v.window.dispatchEvent(new Event('pageshow'))
  expect(v.replace.mock.calls).toEqual([[v.frame.src]])
  // The same restoration asked again while it is under way would start the
  // same navigation twice, and Firefox then loses the frame to automation
  // (#1003).
  v.message()
  expect(v.replace).toHaveBeenCalledOnce()
  // Another page show is a new restoration, even if the first never loaded.
  v.window.dispatchEvent(new Event('pageshow'))
  expect(v.replace).toHaveBeenCalledTimes(2)
  v.place('deck')
  v.place('service')
  v.window.dispatchEvent(new Event('pageshow'))
  expect(v.replace).toHaveBeenCalledTimes(3)
})
