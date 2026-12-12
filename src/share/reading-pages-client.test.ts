import { afterEach, expect, test, vi } from 'vitest'
import { observeReadingPages } from './reading-pages-client'

const origin = 'https://deck.example'
function setup() {
  const win = new EventTarget()
  vi.stubGlobal('window', win)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  const viewer = Object.assign(new EventTarget(), {
    dataset: { slideTotal: '2' },
    querySelector: () => ({ src: origin + '/talk/', dataset: {} }),
  })
  const frames = Array.from({ length: 2 }, () => ({
    contentWindow: { postMessage: vi.fn() },
  }))
  const pages = { closest: () => viewer, querySelectorAll: () => frames }
  const update = vi.fn()
  const dispose = observeReadingPages(pages as unknown as HTMLElement, update)
  function report(source: object, total = 5, from = origin) {
    win.dispatchEvent(
      Object.assign(new Event('message'), {
        source,
        origin: from,
        data: { type: 'slide:page', page: 1, total },
      }),
    )
  }
  return {
    viewer,
    first: frames[0].contentWindow,
    second: frames[1].contentWindow,
    report,
    update,
    dispose,
  }
}
afterEach(() => {
  vi.unstubAllGlobals()
})

test('F49-AC16: Given a reading frame, When it reports twice, Then both reports receive reading mode', () => {
  const { first, report } = setup()
  report(first)
  report(first)
  expect(first.postMessage.mock.calls).toEqual(
    Array(2).fill([{ type: 'slide:reading', mode: 'vertical' }, origin]),
  )
})

test('F49-AC16: Given two reading frames, When their totals differ, Then only the first frame updates the count', () => {
  const { first, second, report, update } = setup()
  report(first, 5)
  report(second, 3)
  expect(update.mock.calls.map(([deck]) => deck.count)).toEqual([2, 5])
})

test('F49-AC16: Given a different origin or an outside window, When it reports a page, Then it receives no reply', () => {
  const { first, report, update } = setup()
  const outside = { postMessage: vi.fn() }
  report(first, 5, 'https://other.example')
  report(outside)
  expect(first.postMessage).not.toHaveBeenCalled()
  expect(outside.postMessage).not.toHaveBeenCalled()
  expect(update).toHaveBeenCalledTimes(1)
})

test('F49-AC16: Given observation has ended, When the viewer and frame report changes, Then neither event is handled', () => {
  const { viewer, first, report, update, dispose } = setup()
  expect(dispose).toBeTypeOf('function')
  dispose?.()
  viewer.dataset.slideTotal = '4'
  viewer.dispatchEvent(new Event('viewer-page-changed'))
  report(first)
  expect(update).toHaveBeenCalledTimes(1)
  expect(first.postMessage).not.toHaveBeenCalled()
})
