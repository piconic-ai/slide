import { afterEach, expect, test, vi } from 'vitest'
import { loadPostFrames } from './post-frames-client'
import { X_POST_ORIGIN } from './x-post'

afterEach(() => vi.unstubAllGlobals())

function post(id: string) {
  return {
    contentWindow: {},
    isConnected: true,
    height: '1',
    src: '',
    dataset: { viewerPostSrc: X_POST_ORIGIN + '/embed/Tweet.html?id=' + id },
    hasAttribute(name: string) {
      return name === 'src' && Boolean(this.src)
    },
    getAttribute(name: string) {
      return name === 'src' ? this.src : null
    },
  }
}

test('Given two displayed posts, updates follow their own window and stop on navigation, replacement and disposal', () => {
  const window = new EventTarget()
  vi.stubGlobal('window', window)
  const one = post('20')
  const two = post('21')
  const stop = loadPostFrames([one, two] as unknown as HTMLIFrameElement[])
  const message = (
    source: object,
    height: unknown,
    origin = X_POST_ORIGIN,
    method = 'twttr.private.resize',
  ) =>
    window.dispatchEvent(
      Object.assign(new Event('message'), {
        origin,
        source,
        data: { 'twttr.embed': { method, params: [{ height }] } },
      }),
    )
  expect(one.src).toBe(one.dataset.viewerPostSrc)
  for (const height of [null, NaN, Infinity, 0, -1, '200'])
    message(one.contentWindow, height)
  message(one.contentWindow, 100, 'https://another.example')
  message(one.contentWindow, 100, X_POST_ORIGIN, 'unrelated')
  message({}, 100)
  expect(one.height).toBe('1')
  message(one.contentWindow, 150.1)
  message(two.contentWindow, 8000)
  expect([one.height, two.height]).toEqual(['151', '4096'])
  window.dispatchEvent(new Event('pagehide'))
  message(one.contentWindow, 500)
  expect(one.height).toBe('151')
  window.dispatchEvent(new Event('pageshow'))
  message(one.contentWindow, 500)
  expect(one.height).toBe('500')
  one.src += '&other=1'
  message(one.contentWindow, 700)
  two.isConnected = false
  message(two.contentWindow, 800)
  stop()
  one.src = one.dataset.viewerPostSrc
  message(one.contentWindow, 900)
  expect([one.height, two.height]).toEqual(['500', '4096'])
})
