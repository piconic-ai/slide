import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { lettersOf } from './opened-picture-write'
import { FACE_SIDE } from './opened-slide'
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
async function open({ areKept = false, at = '', face = '' } = {}) {
  const view = new EventTarget()
  const classes = new Set<string>()
  const remove = vi.fn()
  const cover = Object.assign(new EventTarget(), {
    classList: classes,
    setAttribute() {},
    appendChild() {},
    remove,
  })
  const putImageData = vi.fn()
  const canvas = { getContext: () => ({ putImageData }), remove: vi.fn() }
  const author = Object.assign(new EventTarget(), {
    insertBefore: vi.fn(),
    firstChild: 'O',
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
    createElement: (name: string) => (name === 'canvas' ? canvas : cover),
    querySelector: (selector: string) =>
      selector.endsWith('.author-face') ? author : frame,
  })
  let readOn = () => {}
  const opened = { path: '/@owner/talk', title: 'Talk', picture: null, face }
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
    ImageData: class {
      constructor(
        readonly data: Uint8ClampedArray,
        readonly width: number,
      ) {}
    },
    MutationObserver: class {
      constructor(act: () => void) {
        const before = readOn
        readOn = () => {
          before()
          act()
        }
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
    /** The picture that stands for the author, if any. */
    author: () => {
      if (!author.insertBefore.mock.calls.length) return null
      expect(author.insertBefore.mock.calls).toEqual([[canvas, 'O']])
      const [drawn] = putImageData.mock.calls[0] as [ImageData]
      return { width: drawn.width, pixels: drawn.data.length / 4 }
    },
    /** The picture that the page itself has of them has come, and is drawn then. */
    async authorComes(isDrawn: Promise<unknown>) {
      const come = new Event('load')
      Object.defineProperty(come, 'target', {
        value: { decode: () => isDrawn },
      })
      author.dispatchEvent(come)
      await vi.advanceTimersByTimeAsync(0)
      return canvas.remove.mock.calls.length
    },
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

test('F53-AC21: Given the picture of an author that the list showed, When the page is read, Then it stands beside their name from the first, and no other does', async () => {
  const pixels = new Uint8ClampedArray(4 * FACE_SIDE * FACE_SIDE).fill(200)
  const face = lettersOf(pixels)
  const size = { width: FACE_SIDE, pixels: FACE_SIDE * FACE_SIDE }
  expect((await open({ face })).author()).toEqual(size)
  vi.resetModules()
  expect((await open()).author()).toBeNull()
})

test('F53-AC21: Given such a picture, When the one of the page itself has come, Then it goes once that can be drawn, as another one may let it through', async () => {
  const pixels = new Uint8ClampedArray(4 * FACE_SIDE * FACE_SIDE).fill(200)
  const page = await open({ face: lettersOf(pixels) })
  expect(await page.authorComes(Promise.reject(new Error('Gone')))).toBe(0)
  const isDrawn = Promise.withResolvers<void>()
  expect(await page.authorComes(isDrawn.promise)).toBe(0)
  isDrawn.resolve()
  await vi.advanceTimersByTimeAsync(0)
  expect(page.author()).not.toBeNull()
  expect(await page.authorComes(new Promise(() => {}))).toBe(1)
})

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
