import { afterEach, expect, test, vi } from 'vitest'
import { startEvict, startShell, startViewer } from './viewer-client'
import { EVICT_PATH, OFFLINE_MESSAGE, VIEWER_ATTRIBUTE } from './limits'

afterEach(() => vi.unstubAllGlobals())

const contentBase = 'https://content.example'
const origin = 'https://d-11111111-1111-4111-8111-111111111111.content.example'

function browser() {
  const events = new EventTarget()
  const register = vi.fn(() => Promise.resolve())
  const document = Object.assign(new EventTarget(), {
    readyState: 'loading',
    documentElement: { setAttribute: vi.fn() },
  })
  vi.stubGlobal('window', { caches: {} })
  vi.stubGlobal('navigator', { serviceWorker: { register } })
  vi.stubGlobal('location', new URL('https://slide.example/@alice/deck'))
  vi.stubGlobal('document', document)
  vi.stubGlobal('addEventListener', events.addEventListener.bind(events))
  return { events, document, register }
}

function publicViewer() {
  const slot = { childElementCount: 0, appendChild: vi.fn() }
  const template = { content: { cloneNode: vi.fn() } }
  const stage = Object.assign(new EventTarget(), {
    querySelector: (selector: string) => {
      if (selector.startsWith('iframe')) return frame
      if (selector.includes(VIEWER_ATTRIBUTE.shell)) return holder
      if (selector.startsWith('template')) return template
      return slot
    },
  })
  const holder = {
    getAttribute: (name: string) =>
      name === VIEWER_ATTRIBUTE.shell ? '<html></html>' : contentBase,
  }
  const frame = Object.assign(new EventTarget(), {
    isConnected: true,
    dataset: { share: '/@alice/deck' },
    getAttribute: () => origin + '/',
    closest: () => stage,
    contentWindow: { postMessage: vi.fn() },
  })
  return { frame, stage: stage as unknown as Element, slot }
}

test('Given a public viewer seen twice, when its frame loads and sends a stored message, then the live frame is asked on mount and load and only its own origin can show the band', () => {
  const { events, register } = browser()
  const live = publicViewer()
  const dispose = startViewer(live.stage)
  expect(dispose).toBeTypeOf('function')
  expect(startViewer(live.stage)).toBe(dispose)
  live.frame.dispatchEvent(new Event('load'))
  expect(register).toHaveBeenCalledTimes(1)
  expect(live.frame.contentWindow.postMessage).toHaveBeenCalledTimes(2)
  const stored = (source: object, sourceOrigin: string) =>
    events.dispatchEvent(
      Object.assign(new Event('message'), {
        source,
        origin: sourceOrigin,
        data: { type: OFFLINE_MESSAGE.stored },
      }),
    )
  stored({}, origin)
  stored(live.frame.contentWindow, 'https://other.example')
  expect(live.slot.appendChild).not.toHaveBeenCalled()
  stored(live.frame.contentWindow, origin)
  expect(live.slot.appendChild).toHaveBeenCalledOnce()
  dispose?.()
  live.frame.dispatchEvent(new Event('load'))
  stored(live.frame.contentWindow, origin)
  expect(live.frame.contentWindow.postMessage).toHaveBeenCalledTimes(2)
  expect(live.slot.appendChild).toHaveBeenCalledOnce()
})

test('Given the next viewer replaces an open one, when the earlier load or cleanup occurs, then the new frame remains live and the old one receives no further request', () => {
  browser()
  const old = publicViewer()
  const current = publicViewer()
  const firstStop = startViewer(old.stage)
  const currentStop = startViewer(current.stage)
  firstStop?.()
  old.frame.dispatchEvent(new Event('load'))
  current.frame.dispatchEvent(new Event('load'))
  expect(old.frame.contentWindow.postMessage).toHaveBeenCalledOnce()
  expect(current.frame.contentWindow.postMessage).toHaveBeenCalledTimes(2)
  currentStop?.()
})

test.each([
  ['/@alice/deck/7', origin + '/#7'],
  ['/@alice/deck', origin + '/'],
  ['/@alice/deck/10000', origin + '/'],
])(
  'Given a saved shell opened at %s, its frame starts at the requested slide',
  (path, expected) => {
    const { document } = browser()
    const frame = { dataset: { origin }, src: 'about:blank' }
    Object.assign(document, { querySelector: () => frame })
    Object.assign(document.documentElement, { dataset: { contentBase } })
    vi.stubGlobal('location', new URL(path, 'https://slide.example'))
    startShell()
    expect(frame.src).toBe(expected)
  },
)

test('Given a saved shell whose version no longer matches the content host, its frame stays unloaded', () => {
  const { document } = browser()
  const frame = { dataset: { origin }, src: 'about:blank' }
  Object.assign(document, { querySelector: () => frame })
  Object.assign(document.documentElement, {
    dataset: { contentBase: 'https://another.example' },
  })
  startShell()
  expect(frame.src).toBe('about:blank')
})

test('Given a pending removal, only the designated version frame can confirm it to the management page', () => {
  const { events, document } = browser()
  const frame = { hidden: false, src: '', contentWindow: {} }
  const appendChild = vi.fn()
  Object.assign(document, {
    createElement: () => frame,
    body: { appendChild },
  })
  Object.assign(document.documentElement, { dataset: { contentBase } })
  const postMessage = vi.fn()
  vi.stubGlobal('parent', { postMessage })
  const url = new URL('/_offline/evict', 'https://slide.example')
  vi.stubGlobal('location', url)

  // A malformed or unrelated saved address must not open a frame.
  url.hash = '%'
  startEvict()
  url.hash = 'https://another.example'
  startEvict()
  expect(appendChild).not.toHaveBeenCalled()

  url.hash = encodeURIComponent(origin)
  startEvict()
  expect(appendChild).toHaveBeenCalledExactlyOnceWith(frame)
  expect(frame.src).toBe(origin + EVICT_PATH)
  expect(frame.hidden).toBe(true)
  const report = (source: object, origin: string, type: string) =>
    events.dispatchEvent(
      Object.assign(new Event('message'), { source, origin, data: { type } }),
    )
  report({}, origin, OFFLINE_MESSAGE.evicted)
  report(
    frame.contentWindow,
    'https://another.example',
    OFFLINE_MESSAGE.evicted,
  )
  report(frame.contentWindow, origin, OFFLINE_MESSAGE.stored)
  expect(postMessage).not.toHaveBeenCalled()
  report(frame.contentWindow, origin, OFFLINE_MESSAGE.evicted)
  expect(postMessage).toHaveBeenCalledExactlyOnceWith(
    { type: OFFLINE_MESSAGE.evicted },
    url.origin,
  )
})
