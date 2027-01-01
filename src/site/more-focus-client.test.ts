import { afterEach, expect, test, vi } from 'vitest'
import { showInRow } from './more-focus-client'

afterEach(() => vi.unstubAllGlobals())

/** A card in a list so wide, of which so much is seen. */
function card(at: number, { wide = 1700, seen = 390, drawn = true } = {}) {
  const scrollBy = vi.fn()
  const row = {
    scrollWidth: wide,
    clientWidth: seen,
    getBoundingClientRect: () => ({ left: 0 }),
    scrollBy,
  }
  const element = {
    parentElement: row,
    getClientRects: () => (drawn ? [{}] : []),
    getBoundingClientRect: () => ({ left: at }),
  }
  return { card: element as unknown as HTMLElement, scrollBy }
}
function motion(reduce: boolean) {
  vi.stubGlobal('matchMedia', () => ({ matches: reduce }))
  vi.stubGlobal('getComputedStyle', () => ({ paddingLeft: '18px' }))
}

test.each([
  [false, 'smooth'],
  [true, 'instant'],
])(
  'F44-AC60: Given a row that a slide was added to, When it is to be shown and motion is reduced: %s, Then the row moves on to it: %s',
  (reduce, behavior) => {
    motion(reduce)
    const { card: added, scrollBy } = card(1346)
    expect(showInRow(added)).toBe(true)
    expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ left: 1328, behavior })
  },
)

test('F44-AC60: Given a list that stands in rows, When a slide is added to it, Then nothing moves sideways', () => {
  motion(false)
  const { card: added, scrollBy } = card(700, { wide: 1220, seen: 1220 })
  expect(showInRow(added)).toBe(true)
  expect(scrollBy).not.toHaveBeenCalled()
})

test('F44-AC60: Given a slide that is not there yet, or not drawn, When it is to be shown, Then the next change may show it', () => {
  motion(false)
  const { card: hidden, scrollBy } = card(0, { drawn: false })
  expect(showInRow(hidden)).toBe(false)
  expect(showInRow(undefined)).toBe(false)
  expect(scrollBy).not.toHaveBeenCalled()
})
