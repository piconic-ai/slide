import { afterEach, expect, test, vi } from 'vitest'
import { listenReadingTranslation } from './reading-translation-listen-client'
import {
  READING_TRANSLATION_CLOSED_EVENT,
  READING_TRANSLATION_POSITION_EVENT,
} from './viewer-translation-events'
import { HOLD_ATTRIBUTE } from './viewer-translation-hold'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const position = {
  count: 10,
  scrollTop: -12,
  viewportHeight: 100,
  stride: 100,
  range: { first: 1, last: 4 },
}

function setup(initiallyOpen = false) {
  vi.useFakeTimers()
  vi.stubGlobal(
    'window',
    Object.assign(new EventTarget(), { setTimeout, clearTimeout }),
  )
  vi.stubGlobal('getComputedStyle', () => ({ marginBottom: '12px' }))
  vi.stubGlobal('crypto', { randomUUID: () => 'request' })
  const disconnect = vi.fn()
  vi.stubGlobal(
    'MutationObserver',
    class {
      observe() {}
      disconnect = disconnect
    },
  )

  const events = new EventTarget()
  const attributes = new Set([HOLD_ATTRIBUTE])
  const child = { postMessage: vi.fn() }
  const origin = 'https://deck.example'
  const box = {
    getBoundingClientRect: () => ({ top: 12, height: 88 }),
    firstElementChild: child,
    querySelector: (): EventTarget => frame,
  }
  const frame = Object.assign(new EventTarget(), {
    parentElement: box,
    contentWindow: child,
    src: origin + '/#1',
    contentDocument: { URL: 'about:blank' } as { URL: string } | null,
    hasAttribute: (name: string) => attributes.has(name),
    setAttribute: (name: string) => attributes.add(name),
    removeAttribute: (name: string) => attributes.delete(name),
  })
  const column = {
    hasAttribute: () => false,
    getBoundingClientRect: () => ({ top: 0 }),
    scrollTop: 0,
    clientHeight: 100,
    querySelectorAll: () => [box],
    contains: (node: unknown) => node === frame,
  } as unknown as HTMLElement
  const find = vi.fn((): HTMLElement | null => column)
  const source = {
    answered: () => undefined,
    get: vi.fn(async (_texts: readonly string[]) => ['Hello']),
  }
  const controls = listenReadingTranslation(
    events,
    find,
    {
      source,
      target: 'en',
      caps: { maxSentences: 200, maxSentenceChars: 2000, maxTotalChars: 10000 },
      now: () => Date.now(),
    },
    initiallyOpen,
  )
  function report(data: unknown) {
    window.dispatchEvent(
      Object.assign(new Event('message'), { source: child, origin, data }),
    )
  }
  return {
    ...controls,
    find,
    disconnect,
    source,
    post: child.postMessage,
    held: () => attributes.has(HOLD_ATTRIBUTE),
    load: () => {
      frame.contentDocument = null
      return frame.dispatchEvent(new Event('load'))
    },
    update: (detail: unknown = position) =>
      events.dispatchEvent(
        new CustomEvent(READING_TRANSLATION_POSITION_EVENT, { detail }),
      ),
    close: () =>
      events.dispatchEvent(new CustomEvent(READING_TRANSLATION_CLOSED_EVENT)),
    sendText() {
      report({ type: 'slide:page', page: 1 })
      report({
        type: 'slide:text',
        page: 1,
        id: 'request',
        texts: ['こんにちは'],
      })
    },
  }
}

test('F50-AC79: Given a held frame with a silent script, When it loads after the first position, Then the hold ends exactly four seconds after load', () => {
  const view = setup()
  view.update()
  vi.advanceTimersByTime(5000)
  view.load()
  vi.advanceTimersByTime(3999)
  expect(view.held()).toBe(true)
  view.update()
  vi.advanceTimersByTime(1)
  expect(view.held()).toBe(false)
  view.dispose()
})

test('F50-AC73: Given invalid positions and a missing column, When a valid position arrives with a column, Then only that position starts watching', () => {
  const view = setup()
  view.update(null)
  view.update({ ...position, range: { first: 5, last: 1 } })
  expect(view.find).not.toHaveBeenCalled()
  view.find.mockReturnValueOnce(null)
  view.update()
  expect(view.post).not.toHaveBeenCalled()
  view.update()
  expect(view.post).toHaveBeenCalledTimes(1)
  view.dispose()
})

test('F50-AC73 F50-AC83: Given a retained frame, When positions move out of range and back, Then only the stable return uses the shared source', async () => {
  const view = setup()
  view.update()
  view.sendText()
  view.update({ ...position, scrollTop: 500, range: { first: 4, last: 9 } })
  vi.advanceTimersByTime(600)
  expect(view.source.get).not.toHaveBeenCalled()
  view.update()
  await vi.advanceTimersByTimeAsync(600)
  expect(view.source.get).toHaveBeenCalledWith(['こんにちは'])
  expect(view.post).toHaveBeenCalledWith(
    { type: 'slide:translation', id: 'request', texts: ['Hello'] },
    'https://deck.example',
  )
  view.dispose()
})

test('F50-AC75: Given repeated positions, When reading closes and reopens, Then the watcher is replaced without restoring originals and disposal ends listening', () => {
  const view = setup()
  view.update()
  view.update()
  view.close()
  expect(view.disconnect).toHaveBeenCalledTimes(1)
  expect(view.held()).toBe(false)
  view.update()
  view.dispose()
  view.update()
  expect(view.disconnect).toHaveBeenCalledTimes(2)
  const request = [{ type: 'slide:page-request' }, 'https://deck.example']
  expect(view.post.mock.calls).toEqual([request, request])
})

test('F50-AC73: Given an already open column, When listening starts, Then the visible frame can be translated without another scroll', async () => {
  const view = setup(true)
  view.sendText()
  await vi.advanceTimersByTimeAsync(600)
  expect(view.source.get).toHaveBeenCalledWith(['こんにちは'])
  view.dispose()
})
