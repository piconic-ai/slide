import { afterEach, expect, test, vi } from 'vitest'
import { observeReadingPages, openProbeFrame } from './reading-pages-client'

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

test.each(['fullscreen', null])(
  'F49-AC38: Given a deck with allow %s When opening a probe Then append an inert iframe with the deck permissions',
  (allow) => {
    const attributes = new Map([
      ['sandbox', 'allow-scripts allow-same-origin'],
      ['referrerpolicy', 'no-referrer'],
    ])
    if (allow !== null) attributes.set('allow', allow)
    const like = {
      src: origin,
      getAttribute: (name: string) => attributes.get(name) ?? null,
    }
    const copied = new Map<string, string>()
    const frame = {
      setAttribute: (name: string, value: string) => copied.set(name, value),
      style: Object.freeze({}),
    }
    const createElement = vi.fn(() => frame)
    vi.stubGlobal('document', { createElement })
    const appended = {}
    const appendChild = vi.fn(() => appended)
    const src = origin + '/talk/#9999'
    expect(
      openProbeFrame(
        { appendChild } as unknown as HTMLElement,
        src,
        like as HTMLIFrameElement,
      ),
    ).toBe(appended)
    expect(createElement).toHaveBeenCalledWith('iframe')
    expect(appendChild).toHaveBeenCalledWith(frame)
    expect(frame.style).toEqual({})
    expect(copied).toEqual(new Map([...attributes, ['aria-hidden', 'true']]))
    expect(frame).toMatchObject({
      className: 'reading-probe',
      tabIndex: -1,
      title: '',
      inert: true,
      src,
    })
  },
)

test('F49-AC47: Given an owner deck, When a probe opens, Then the named frame requests page 9999 without a source', () => {
  const frame = { dataset: {}, setAttribute: vi.fn() }
  vi.stubGlobal('document', { createElement: () => frame })
  openProbeFrame(
    { appendChild: (child: unknown) => child } as HTMLElement,
    origin + '/#9999',
    {
      src: '',
      dataset: { origin },
      getAttribute: () => null,
    } as unknown as HTMLIFrameElement,
  )
  expect(frame).toMatchObject({
    name: 'reading-probe',
    dataset: { launchPage: '9999' },
  })
  expect(frame).not.toHaveProperty('src')
})

test('F49-AC38: Given an open probe When the viewer reports a total Then remove the probe and ignore its late page report', () => {
  const { first, report, viewer, probeWindow, remove, update } = setup(null)
  report(first, null)
  viewer.dataset.slideTotal = '7'
  viewer.dispatchEvent(new Event('viewer-page-changed'))
  expect(remove).toHaveBeenCalledTimes(1)
  expect(update).toHaveBeenLastCalledWith({
    url: origin + '/talk/',
    count: 7,
    total: 7,
  })
  const calls = update.mock.calls.length
  report(probeWindow, null, origin, 9999)
  expect(update).toHaveBeenCalledTimes(calls)
  expect(update.mock.lastCall?.[0].count).toBe(7)
})

test('F49-AC38: Given no known count When the first frame reports a total below its page Then open a probe and keep the count unknown', () => {
  const { first, report, probe, update } = setup(null)
  report(first, 2, origin, 3)
  expect(probe).toHaveBeenCalledTimes(1)
  expect(update).toHaveBeenLastCalledWith({
    url: origin + '/talk/',
    count: null,
    total: null,
  })
})

test('F49-AC38: Given no total When reading frames report repeatedly Then open one probe at the maximum page', () => {
  const { first, second, report, probe, host, deck } = setup(null)
  report(second, null)
  expect(probe).toHaveBeenCalledTimes(1)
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

test('F49-AC16/F49-AC48: Given two reading frames When page two reports a new total Then update the count and reply to the frame', () => {
  const { first, second, report, update } = setup()
  report(first, 5)
  report(second, 3, origin, 2)
  expect(update.mock.calls.map(([deck]) => deck.count)).toEqual([2, 5, 3])
  expect(second.postMessage).toHaveBeenCalledWith(
    { type: 'slide:reading', mode: 'vertical' },
    origin,
  )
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
