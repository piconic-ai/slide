import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const kept = new Map<string, string>()
const other = {} as Element
const button = {} as Element
/** What is at the place of the mark, and nothing out of the window. */
const page = { hidden: false, over: button }

/** The page anew, as it is after each load. */
async function load() {
  vi.resetModules()
  return import('./translation-told-client')
}

beforeEach(() => {
  kept.clear()
  Object.assign(page, { hidden: false, over: button })
  vi.stubGlobal('window', { innerHeight: 700 })
  vi.stubGlobal('document', {
    get hidden() {
      return page.hidden
    },
    elementFromPoint: (x: number, y: number) =>
      x === 322 && y >= 0 && y < 700 ? page.over : null,
  })
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => kept.set(key, value),
  })
})
afterEach(() => vi.unstubAllGlobals())

const markAt = (top: number) =>
  ({
    getBoundingClientRect: () => ({
      left: 300,
      right: 344,
      top,
      bottom: top + 44,
    }),
    contains: (element: unknown) => element === button,
  }) as unknown as Element

test('F50-AC284: Given a browser whose reader has not seen the words, When they have, Then it is no news from then on', async () => {
  const first = await load()
  expect(first.isNewsAt(markAt(400))).toBe(true)
  first.keepTold()
  expect(first.isNewsAt(markAt(400))).toBe(false)
  const second = await load()
  expect(second.isNewsAt(markAt(400))).toBe(false)
})

test.each([
  ['over the window', -30, false],
  ['with just room for the words under it', 632, true],
  ['without that room', 633, false],
  ['under the window', 800, false],
])(
  'F50-AC284: Given a mark %s, When the first translation comes, Then the words are for now: %s',
  async (_, top, isNow) => {
    const { isNewsAt } = await load()
    expect(isNewsAt(markAt(top))).toBe(isNow)
  },
)

test.each([
  ['something else over it', { over: other }],
  ['its page in another tab', { hidden: true }],
])(
  'F50-AC284: Given a mark with %s, When the first translation comes, Then the words wait for the next',
  async (_, state) => {
    const { isNewsAt } = await load()
    Object.assign(page, state)
    expect(isNewsAt(markAt(400))).toBe(false)
    Object.assign(page, { hidden: false, over: button })
    expect(isNewsAt(markAt(400))).toBe(true)
  },
)

test('F50-AC284: Given a browser that keeps nothing, When its reader has seen the words, Then it is no news for as long as the page is open', async () => {
  const refuse = () => {
    throw new DOMException('denied', 'SecurityError')
  }
  vi.stubGlobal('localStorage', { getItem: refuse, setItem: refuse })
  const { isNewsAt, keepTold } = await load()
  expect(isNewsAt(markAt(400))).toBe(true)
  keepTold()
  expect(isNewsAt(markAt(400))).toBe(false)
})
