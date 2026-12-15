import { afterEach, expect, test, vi } from 'vitest'
import type { startFlipCount } from './reading-flip-client'
import { FLIP_START_DELAY_MS } from './reading-pages-client'
import { observeReadingPages, openProbeFrame } from './reading-pages-client'

import type { verifyReadingFrames } from './reading-verify-client'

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
    toggleAttribute: vi.fn(),
    removeAttribute: vi.fn(),
    parentElement: host,
    closest: () => viewer,
    querySelectorAll: () => frames,
  }
  const update = vi.fn()
  const probeWindow = { postMessage: vi.fn() }
  const remove = vi.fn()
  const stopFlip = vi.fn()
  const stopVerify = vi.fn()
  const verify = vi.fn<typeof verifyReadingFrames>(() => stopVerify)
  const cancel = vi.fn()
  const schedule = vi.fn((_callback: () => void, _delayMs: number) => cancel)
  const flip = vi.fn<typeof startFlipCount>(() => stopFlip)
  const probe = vi.fn(() => ({
    contentWindow: probeWindow as unknown as Window,
    remove,
  }))
  const dispose = observeReadingPages(
    pages as unknown as HTMLElement,
    update,
    probe,
    flip,
    schedule,
    verify,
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
    pages,
    verify,
    stopVerify,
    schedule,
    cancel,
    flip,
    stopFlip,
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

function setupEcho() {
  const state = setup(null)
  state.report(state.first, null)
  state.report(state.probeWindow, null, origin, 9999)
  return state
}

test('F49-AC49: Given repeated echoes When the scheduled callback runs Then start one flip and keep the probe', () => {
  const { report, probeWindow, flip, stopFlip, remove, host, deck, schedule } =
    setupEcho()
  report(probeWindow, null, origin, 9999)
  expect(schedule).toHaveBeenCalledTimes(1)
  expect(schedule).toHaveBeenCalledWith(
    expect.any(Function),
    FLIP_START_DELAY_MS,
  )
  expect(flip).not.toHaveBeenCalled()
  schedule.mock.calls[0][0]()
  expect(remove).not.toHaveBeenCalled()
  expect(flip).toHaveBeenCalledTimes(1)
  expect(flip).toHaveBeenCalledWith(
    host,
    { url: deck.src, origin, like: deck },
    expect.any(Function),
  )
  expect(stopFlip).not.toHaveBeenCalled()
})

function setupFlipping() {
  const state = setupEcho()
  state.schedule.mock.calls[0][0]()
  return state
}

test('F49-AC49: Given a pending flip When counting starts Then verify frames once with the latest signatures through completion', () => {
  const { pages, verify, stopVerify, schedule, flip } = setupEcho()
  expect(verify).not.toHaveBeenCalled()
  schedule.mock.calls[0][0]()
  expect(verify).toHaveBeenCalledTimes(1)
  expect(verify).toHaveBeenCalledWith(pages, origin, expect.any(Function))
  const signatures = verify.mock.calls[0][2]
  const onFlip = flip.mock.calls[0][2]
  onFlip({ kind: 'pages', count: 1, signatures: ['a'] })
  expect(signatures()).toEqual(['a'])
  onFlip({ kind: 'pages', count: 2, signatures: ['a', 'b'] })
  expect(signatures()).toEqual(['a', 'b'])
  const finalSignatures = ['a', 'b']
  onFlip({ kind: 'done', count: 2, signatures: finalSignatures })
  expect(signatures()).toBe(finalSignatures)
  expect(stopVerify).not.toHaveBeenCalled()
})

test.each([
  'flipping fails',
  'a total arrives',
  'the probe reaches its last page',
  'observation ends',
])(
  'F49-AC49: Given active frame verification When %s Then stop verification and clear the signatures',
  (event) => {
    const { flip, verify, stopVerify, first, report, probeWindow, dispose } =
      setupFlipping()
    const signatures = verify.mock.calls[0][2]
    const onFlip = flip.mock.calls[0][2]
    onFlip({ kind: 'pages', count: 1, signatures: ['a'] })
    switch (event) {
      case 'flipping fails':
        onFlip({ kind: 'failed' })
        break
      case 'a total arrives':
        report(first, 7)
        break
      case 'the probe reaches its last page':
        report(probeWindow, null, origin, 5)
        break
      case 'observation ends':
        dispose?.()
        break
    }
    expect(stopVerify).toHaveBeenCalledTimes(1)
    expect(signatures()).toEqual([])
  },
)

test('F49-AC49: Given a pending flip When the probe reports its last page Then cancel the flip and use the probe count', () => {
  const { report, probeWindow, update, deck, cancel, schedule, flip } =
    setupEcho()
  report(probeWindow, null, origin, 5)
  expect(cancel).toHaveBeenCalledTimes(1)
  schedule.mock.calls[0][0]()
  expect(flip).not.toHaveBeenCalled()
  expect(update).toHaveBeenLastCalledWith({
    url: deck.src,
    count: 5,
    total: null,
  })
})

test('F49-AC49: Given an active flip When the probe reports its last page Then stop flipping and use the probe count', () => {
  const { report, probeWindow, update, deck, stopFlip } = setupFlipping()
  report(probeWindow, null, origin, 5)
  expect(stopFlip).toHaveBeenCalledTimes(1)
  expect(update).toHaveBeenLastCalledWith({
    url: deck.src,
    count: 5,
    total: null,
  })
})

test('F49-AC49: Given a pending flip When observation ends Then cancel the callback', () => {
  const { dispose, cancel, schedule, flip } = setupEcho()
  dispose?.()
  expect(cancel).toHaveBeenCalledTimes(1)
  schedule.mock.calls[0][0]()
  expect(flip).not.toHaveBeenCalled()
})

test('F49-AC49: Given a viewer total When a frame reports Then skip the probe and the scheduled flip', () => {
  const { first, report, probe, schedule } = setup()
  report(first, null)
  expect(probe).not.toHaveBeenCalled()
  expect(schedule).not.toHaveBeenCalled()
})

test('F49-AC49: Given a pending flip When a frame reports its total Then cancel the flip and remove the probe', () => {
  const { first, report, cancel, schedule, flip, remove } = setupEcho()
  report(first, 7)
  expect(cancel).toHaveBeenCalledTimes(1)
  schedule.mock.calls[0][0]()
  expect(flip).not.toHaveBeenCalled()
  expect(remove).toHaveBeenCalledTimes(1)
})

test('F49-AC49: Given a flip frame When pages arrive and counting finishes Then publish each count with an unknown total', () => {
  const { flip, update, deck, remove } = setupFlipping()
  const onFlip = flip.mock.calls[0][2]
  update.mockClear()
  const signatures = ['s1', 's2', 's3']
  for (const count of [1, 2, 3])
    onFlip({ kind: 'pages', count, signatures: signatures.slice(0, count) })
  expect(update.mock.calls).toEqual(
    [1, 2, 3].map((count) => [{ url: deck.src, count, total: null }]),
  )
  expect(remove).not.toHaveBeenCalled()
  onFlip({ kind: 'done', count: 3, signatures })
  expect(remove).toHaveBeenCalledTimes(1)
  expect(update).toHaveBeenLastCalledWith({
    url: deck.src,
    count: 3,
    total: null,
  })
})

test('F49-AC49: Given a partial count When flipping fails Then discard the count', () => {
  const { flip, update, deck, remove } = setupFlipping()
  const onFlip = flip.mock.calls[0][2]
  onFlip({ kind: 'pages', count: 2, signatures: ['s1', 's2'] })
  update.mockClear()
  onFlip({ kind: 'failed' })
  expect(remove).toHaveBeenCalledTimes(1)
  expect(update).toHaveBeenCalledWith({
    url: deck.src,
    count: null,
    total: null,
  })
})

test('F49-AC49: Given a partial count When a reading frame reports its total Then stop flipping and use the reported total', () => {
  const { flip, update, deck, report, first, stopFlip, remove } =
    setupFlipping()
  flip.mock.calls[0][2]({ kind: 'pages', count: 2, signatures: ['s1', 's2'] })
  report(first, 7)
  expect(stopFlip).toHaveBeenCalledTimes(1)
  expect(remove).toHaveBeenCalledTimes(1)
  expect(update).toHaveBeenLastCalledWith({ url: deck.src, count: 7, total: 7 })
})

test('F49-AC49: Given an active flip frame When observation ends Then stop flipping and ignore late counts', () => {
  const { flip, update, dispose, stopFlip } = setupFlipping()
  dispose?.()
  expect(stopFlip).toHaveBeenCalledTimes(1)
  update.mockClear()
  flip.mock.calls[0][2]({ kind: 'pages', count: 2, signatures: ['s1', 's2'] })
  expect(update).not.toHaveBeenCalled()
})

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
