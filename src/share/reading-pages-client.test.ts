import { afterEach, expect, test, vi } from 'vitest'
import { observeReadingPages } from './reading-pages-client'

const origin = 'https://deck.example'
function setup(slideTotal: string | null = '2') {
  const win = new EventTarget()
  vi.stubGlobal('window', win)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  const deck = { src: origin + '/talk/', dataset: {} }
  const viewer = Object.assign(new EventTarget(), {
    dataset: { slideTotal: slideTotal ?? undefined },
    querySelector: () => deck,
  })
  const frames = Array.from({ length: 2 }, () => ({
    contentWindow: { postMessage: vi.fn() },
  }))
  const host = {}
  const pages = {
    parentElement: host,
    closest: () => viewer,
    querySelectorAll: () => frames,
  }
  const update = vi.fn()
  const probeWindow = { postMessage: vi.fn() }
  const remove = vi.fn()
  const probe = vi.fn(() => ({
    contentWindow: probeWindow as unknown as Window,
    remove,
  }))
  const dispose = observeReadingPages(
    pages as unknown as HTMLElement,
    update,
    probe,
  )
  function report(
    source: object,
    total: number | null = 5,
    from = origin,
    page = 1,
  ) {
    win.dispatchEvent(
      Object.assign(new Event('message'), {
        source,
        origin: from,
        data: {
          type: 'slide:page',
          page,
          ...(total === null ? {} : { total }),
        },
      }),
    )
  }
  return {
    probe,
    probeWindow,
    remove,
    host,
    deck,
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

test('F49-AC38: Given no total When the first frame reports repeatedly Then open one probe at the maximum page', () => {
  const { first, second, report, probe, host, deck } = setup(null)
  report(second, null)
  expect(probe).not.toHaveBeenCalled()
  report(first, null)
  report(first, null)
  expect(probe.mock.calls).toEqual([[host, origin + '/talk/#9999', deck]])
})

test('F49-AC39: Given an open probe When only the requested page is echoed Then the count stays unknown until the probe reports its last page', () => {
  const { first, report, probeWindow, update, remove, dispose } = setup(null)
  const url = origin + '/talk/'
  report(first, null)
  report(probeWindow, null, origin, 9999)
  report({}, null, origin, 4)
  report(probeWindow, null, 'https://other.example', 4)
  expect(update.mock.calls).toEqual([[{ url, count: null, total: null }]])
  report(probeWindow, null, origin, 5)
  expect(update).toHaveBeenLastCalledWith({ url, count: 5, total: null })
  expect(probeWindow.postMessage).not.toHaveBeenCalled()
  expect(remove).not.toHaveBeenCalled()
  report(first, 5)
  expect(update).toHaveBeenLastCalledWith({ url, count: 5, total: 5 })
  expect(remove).toHaveBeenCalledTimes(1)
  dispose?.()
  expect(remove).toHaveBeenCalledTimes(1)
})

test.each([
  ['2', null],
  [null, 5],
] as const)(
  'F49-AC38: Given viewer total %s When the first frame reports total %s Then skip the probe',
  (viewerTotal, total) => {
    const { first, report, probe } = setup(viewerTotal)
    report(first, total)
    expect(probe).not.toHaveBeenCalled()
  },
)

test('F49-AC38: Given an open probe When observation ends Then remove the probe', () => {
  const { first, report, remove, dispose } = setup(null)
  report(first, null)
  dispose?.()
  expect(remove).toHaveBeenCalledTimes(1)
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
