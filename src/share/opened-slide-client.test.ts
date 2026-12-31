import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { FADE_MS, WORDS_KEPT, WORDS_MS } from './slides-first'

beforeEach(() => {
  vi.useFakeTimers()
  // It is a script of a page, and does all as it is loaded.
  vi.resetModules()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/** A page of slides on their way, which was opened from a list. */
async function open({ areKept = false, at = '' } = {}) {
  const view = new EventTarget()
  const classes = new Set<string>()
  const remove = vi.fn()
  const cover = Object.assign(new EventTarget(), {
    classList: classes,
    setAttribute() {},
    appendChild() {},
    remove,
  })
  const frame = Object.assign(new EventTarget(), {
    id: 'deck',
    src: 'https://slides.example/' + at,
    contentWindow: {},
    parentNode: { insertBefore: vi.fn() },
    hasAttribute: (name: string) => areKept && name === WORDS_KEPT,
  })
  const page = Object.assign(new EventTarget(), {
    readyState: 'loading',
    documentElement: { removeAttribute() {} },
    createElement: () => cover,
    querySelector: () => frame,
  })
  let readOn = () => {}
  const opened = { path: '/@owner/talk', title: 'Talk', picture: null }
  for (const [name, value] of Object.entries({
    document: page,
    location: { pathname: opened.path, hash: '' },
    sessionStorage: {
      getItem: () => JSON.stringify(opened),
      removeItem() {},
    },
    localStorage: { getItem: () => null },
    addEventListener: view.addEventListener.bind(view),
    requestAnimationFrame: (draw: () => void) => setTimeout(draw, 16),
    MutationObserver: class {
      constructor(act: () => void) {
        readOn = act
      }
      observe() {}
      disconnect() {}
    },
  }))
    vi.stubGlobal(name, value)
  await import('./opened-slide-client')
  readOn()
  expect(frame.parentNode.insertBefore).toHaveBeenCalledOnce()
  return {
    tell: (type: string, page = 1) =>
      view.dispatchEvent(
        Object.assign(new Event('message'), {
          source: frame.contentWindow,
          data: { type, page },
        }),
      ),
    press: () => cover.dispatchEvent(new Event('click')),
    choose: (kind: string) =>
      page.dispatchEvent(
        new CustomEvent('reading-translation-state', { detail: { kind } }),
      ),
    /** Two frames later, as what the slides have drawn is on the screen. */
    isGoing() {
      vi.advanceTimersByTime(32)
      return classes.has('going')
    },
    timesRemoved() {
      vi.advanceTimersByTime(FADE_MS)
      return remove.mock.calls.length
    },
  }
}
type Page = Awaited<ReturnType<typeof open>>

test('F53-AC4: Given the cover that a list was left by, When the slides have drawn something, Then it goes, once', async () => {
  const page = await open()
  page.tell('slide:page')
  expect(page.isGoing()).toBe(false)
  page.tell('slide:shown')
  page.tell('slide:shown')
  expect(page.isGoing()).toBe(true)
  expect(page.timesRemoved()).toBe(1)
})

test('F53-AC4: Given slides opened at their second page, which some say only after the first, When they are turned from there, Then the cover goes, and not before', async () => {
  const page = await open({ at: '#2' })
  page.tell('slide:page', 1)
  page.tell('slide:page', 2)
  expect(page.isGoing()).toBe(false)
  page.tell('slide:page', 3)
  expect(page.isGoing()).toBe(true)
})

test('F50-AC301: Given such slides that are drawn long after they were opened, When they are translated a moment later, Then the cover stays until then', async () => {
  const page = await open({ areKept: true })
  // It would go by itself after eight seconds.
  vi.advanceTimersByTime(7_900)
  page.tell('slide:shown')
  vi.advanceTimersByTime(WORDS_MS - 100)
  expect(page.isGoing()).toBe(false)
  page.tell('slide:translated')
  expect(page.isGoing()).toBe(true)
})

test('F50-AC301: Given such slides that are translated before there is anything of them to be seen, When they are drawn, Then the cover stays until that, and no longer', async () => {
  const page = await open({ areKept: true })
  page.tell('slide:translated')
  expect(page.isGoing()).toBe(false)
  page.tell('slide:shown')
  expect(page.isGoing()).toBe(true)
})

test('F50-AC301: Given such slides that are not translated, When they say again that they are drawn, Then the cover stays no longer for that', async () => {
  const page = await open({ areKept: true })
  page.tell('slide:shown')
  vi.advanceTimersByTime(WORDS_MS - 100)
  page.tell('slide:shown')
  expect(page.isGoing()).toBe(false)
  vi.advanceTimersByTime(100)
  expect(page.isGoing()).toBe(true)
})

test.each<[string, (page: Page) => unknown]>([
  ['the slides are translated', (page) => page.tell('slide:translated')],
  ['the slides are turned', (page) => page.tell('slide:page', 2)],
  ['the reader presses it', (page) => page.press()],
  ['the reader asks for the original', (page) => page.choose('original')],
  ['no translation comes for a while', () => vi.advanceTimersByTime(WORDS_MS)],
])(
  'F50-AC301: Given slides whose words came with the page in the language of the reader, and that have drawn their own, When %s, Then the cover goes, and not before',
  async (_, act) => {
    const page = await open({ areKept: true })
    page.tell('slide:shown')
    page.choose('auto-unseen')
    vi.advanceTimersByTime(WORDS_MS - 100)
    expect(page.isGoing()).toBe(false)
    act(page)
    expect(page.isGoing()).toBe(true)
    // Neither what is told later nor what was to end the wait does it again.
    page.tell('slide:translated')
    vi.advanceTimersByTime(WORDS_MS)
    expect(page.timesRemoved()).toBe(1)
  },
)
