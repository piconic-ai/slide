import { afterEach, expect, test, vi } from 'vitest'
import { watchArticleFrameTranslation } from './article-frame-translation-client'

const origin = 'https://d-public.example'
const request = { type: 'slide:page-request' }

afterEach(() => vi.unstubAllGlobals())

function childWindow(blank = false) {
  return {
    location: {
      get href(): string {
        if (blank) return 'about:blank'
        throw new DOMException('Cross-origin access', 'SecurityError')
      },
    },
    postMessage: vi.fn(() => {
      if (blank) throw new Error('Unexpected post to about:blank')
    }),
  }
}

function register(contentWindow: ReturnType<typeof childWindow>) {
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal(
    'MutationObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  const frame = Object.assign(new EventTarget(), {
    isConnected: true,
    src: origin + '/#3',
    contentWindow,
  })
  const box = {
    dataset: { articleFrame: origin, articleFramePage: '3' },
    querySelector: () => frame,
  }
  const viewer = Object.assign(new EventTarget() as Element, {
    ownerDocument: { location: { origin: 'https://viewer.example' } },
    querySelector: () => ({ src: origin + '/' }),
    querySelectorAll: () => [box],
    contains: (element: unknown) => element === box,
  })
  const stop = watchArticleFrameTranslation(viewer, {
    source: { answered: () => undefined, get: async () => null },
    choice: {
      read: () => ({ kind: 'auto-unseen' }),
      subscribe: () => () => {},
    },
    caps: { maxSentences: 3, maxSentenceChars: 20, maxTotalChars: 40 },
    target: 'en',
  })
  return { frame, stop }
}

function reportPage(source: ReturnType<typeof childWindow>) {
  window.dispatchEvent(
    Object.assign(new Event('message'), {
      source,
      origin,
      data: { type: 'slide:page', page: 3 },
    }),
  )
}

test('F50-AC206: Given an about:blank frame at registration, When a different window loads, Then only the new window receives a page request', () => {
  const blank = childWindow(true)
  const { frame, stop } = register(blank)
  expect(blank.postMessage).not.toHaveBeenCalled()
  const child = childWindow()
  frame.contentWindow = child
  frame.dispatchEvent(new Event('load'))
  expect(blank.postMessage).not.toHaveBeenCalled()
  expect(child.postMessage).toHaveBeenCalledExactlyOnceWith(request, origin)
  stop()
})

test('F50-AC206: Given a loaded cross-origin frame, When registered, Then it receives a page request immediately', () => {
  const child = childWindow()
  const { stop } = register(child)
  expect(child.postMessage).toHaveBeenCalledExactlyOnceWith(request, origin)
  stop()
})

test('F50-AC206: Given a replacement window, When both windows report the page, Then only the new reply triggers a text request', () => {
  const old = childWindow()
  const { frame, stop } = register(old)
  const child = childWindow()
  frame.contentWindow = child
  frame.dispatchEvent(new Event('load'))
  reportPage(old)
  expect(old.postMessage).toHaveBeenCalledExactlyOnceWith(request, origin)
  expect(child.postMessage).toHaveBeenCalledExactlyOnceWith(request, origin)
  reportPage(child)
  expect(child.postMessage).toHaveBeenLastCalledWith(
    { type: 'slide:text-request', id: expect.any(String) },
    origin,
  )
  stop()
})

test('F50-AC206: Given a failed post, When the frame reports its page before reloading, Then the parent waits for load and asks again', () => {
  const child = childWindow()
  child.postMessage.mockImplementationOnce(() => {
    throw new Error('Navigation in progress')
  })
  const { frame, stop } = register(child)
  reportPage(child)
  expect(child.postMessage).toHaveBeenCalledOnce()
  frame.dispatchEvent(new Event('load'))
  expect(child.postMessage).toHaveBeenNthCalledWith(2, request, origin)
  stop()
})
