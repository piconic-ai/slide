import { afterEach, expect, test, vi } from 'vitest'
import { OPEN_PANEL } from './list-title-translation'
import { watchTranslatedImages } from './translated-image-client'

const cover = '/covers/12345678-1234-4123-8123-123456789abc.jpg'
const english = cover.replace('/covers/', '/covers/en/')
const selector =
  '.timeline-card-body a.card-cover.compact-slide .deck-cover > img[data-cover]'

function setup(lang: string) {
  vi.useFakeTimers()
  const html = { lang }
  const ancestor = { hidden: false, parentElement: html }
  const original = {
    hidden: false,
    complete: true,
    naturalWidth: 100,
    parentElement: { dataset: {} },
    after: vi.fn(),
    matches: (query: string) => query === selector,
    closest: (query: string) =>
      query === '[hidden]' && ancestor.hidden ? ancestor : null,
    getAttribute: (name: string) => (name === 'src' ? cover : null),
    getBoundingClientRect: () => ({ top: 0, bottom: 10 }),
  }
  const root = Object.assign(new EventTarget(), {
    isConnected: true,
    parentElement: ancestor,
    querySelector(query: string): unknown {
      if (query === OPEN_PANEL) return panel
    },
  })
  const panel = {
    parentElement: root,
    contains: (node: unknown) => node === original,
    querySelectorAll: (query: string) =>
      original.matches(query) ? [original] : [],
  }
  class Observer {
    observe() {}
    disconnect() {}
    takeRecords = () => []
  }
  class Picture {
    async decode() {}
    remove() {}
  }
  const frames: FrameRequestCallback[] = []
  vi.stubGlobal('MutationObserver', Observer)
  vi.stubGlobal('Image', Picture)
  vi.stubGlobal(
    'window',
    Object.assign(new EventTarget(), { innerHeight: 100 }),
  )
  vi.stubGlobal('document', {
    documentElement: html,
    querySelector: () => root,
  })
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) =>
    frames.push(fn),
  )
  const send = vi.fn<typeof fetch>(async () => new Response())
  return {
    ancestor,
    original,
    send,
    start: () =>
      watchTranslatedImages(
        document.querySelector('.home-tabs')!,
        true,
        'en',
        send,
      ),
    frame: () => frames.splice(0).forEach((fn) => fn(0)),
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

test('F50-AC224: Given a pending English image, When a non-observed ancestor is hidden and shown again around the response, Then the shot is requested again and the layer appears once', async () => {
  const v = setup('en')
  const reply = Promise.withResolvers<Response>()
  v.send.mockReturnValueOnce(reply.promise)
  v.start()
  expect(v.send).toHaveBeenCalledOnce()
  // Above the tab root, hidden changes produce no observer records.
  v.ancestor.hidden = true
  reply.resolve(new Response())
  await vi.advanceTimersByTimeAsync(0)
  expect(v.original.after).not.toHaveBeenCalled()

  v.ancestor.hidden = false
  window.dispatchEvent(new Event('scroll'))
  expect(v.send).toHaveBeenCalledTimes(2)
  expect(v.send.mock.calls.map(([url]) => url)).toEqual([english, english])
  expect(v.send.mock.calls[0][1]?.signal?.aborted).toBe(true)
  await vi.advanceTimersByTimeAsync(0)
  v.frame()
  v.frame()
  expect(v.original.after).toHaveBeenCalledOnce()
  expect(v.original.after).toHaveBeenCalledWith(
    expect.objectContaining({ src: english }),
  )
})

test('F50-AC224: Given a Japanese document and an English watcher, When the watcher starts, Then no request is made', () => {
  const v = setup('ja')
  v.start()
  expect(v.send).not.toHaveBeenCalled()
})
