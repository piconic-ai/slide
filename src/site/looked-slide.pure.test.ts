import { expect, test } from 'vitest'
import { lookedAt } from './looked-slide'

/** Covers 100 high, as rows of so many of them, 40 apart, from `top` on. */
const list = (top: number, rows: readonly number[]) =>
  rows.flatMap((across, row) =>
    Array.from({ length: across }, (_, n) => ({
      left: n * 200,
      right: n * 200 + 180,
      top: top + row * 140,
      bottom: top + row * 140 + 100,
    })),
  )
/** What is looked at on a screen of 1000 by 1000 of a page so high, read down to `above`. */
const at = (
  covers: ReturnType<typeof list>,
  page: number,
  above: number,
): number | null =>
  lookedAt(
    covers.map((cover) => ({
      ...cover,
      top: cover.top - above,
      bottom: cover.bottom - above,
    })),
    { width: 1000, height: 1000, above, below: page - 1000 - above },
  )
/** What is looked at one after the other, while the whole page is read. */
function turns(covers: ReturnType<typeof list>, page: number) {
  const seen: (number | null)[] = []
  for (let above = 0; above <= page - 1000; above += 1) {
    const looked = at(covers, page, above)
    if (looked !== seen.at(-1)) seen.push(looked)
  }
  return seen
}

test('F52-AC18: Given a list one cover wide, When the page is read, Then each cover has its turn, the first where the page begins and the last where it ends', () => {
  const covers = list(300, Array<number>(12).fill(1))
  expect(turns(covers, 2200)).toEqual(covers.map((_, n) => n))
})

test('F52-AC18: Given covers that stand side by side, When the page is read, Then those of a row have their turn from the left, also with fewer in the last row', () => {
  expect(turns(list(300, [2, 2, 2, 1]), 1500)).toEqual([0, 1, 2, 3, 4, 5, 6])
  expect(turns(list(100, [4, 4, 3]), 1400)).toEqual(
    Array.from({ length: 11 }, (_, n) => n),
  )
})

test('F52-AC18: Given covers of one row that are not placed quite as high, When the page is read, Then they have their turn from the left all the same', () => {
  const uneven = list(300, [3, 3]).map((cover, n) => {
    const by = [0.03, 0, 0.015][n % 3]!
    return { ...cover, top: cover.top + by, bottom: cover.bottom + by }
  })
  expect(turns(uneven, 1400)).toEqual([0, 1, 2, 3, 4, 5])
})

test('F52-AC18: Given covers that the page keeps hidden, When it is read, Then they have no turn', () => {
  const hidden = { left: 0, right: 0, top: 0, bottom: 0 }
  const covers = list(300, [1, 1, 1])
  // Wherever the page is, something hidden stands at the corner of the screen.
  for (const above of [0, 300, 600])
    expect(
      lookedAt(
        [
          hidden,
          ...covers.map((cover) => ({
            ...cover,
            top: cover.top - above,
            bottom: cover.bottom - above,
          })),
          hidden,
        ],
        { width: 1000, height: 1000, above, below: 600 - above },
      ),
    ).toBe(at(covers, 1600, above)! + 1)
  const screen = { width: 1000, height: 1000, above: 0, below: 0 }
  expect(lookedAt([hidden], screen)).toBeNull()
})

test('F52-AC18: Given two lists side by side, When the page is read, Then their rows are read as one', () => {
  const [left, right] = [list(300, [1, 1, 1]), list(300, [1, 1, 1])]
  const beside = right.map((cover) => ({ ...cover, left: 500, right: 680 }))
  // In the order of the page, one list comes after the other.
  expect(turns([...left, ...beside], 1600)).toEqual([0, 3, 1, 4, 2, 5])
})

test('F52-AC18, F44-AC60: Given rows that reach past the screen, When the page is read, Then each has one turn, which is that of the cover that is seen the most as the row is moved', () => {
  /** A row of five covers 360 wide and 16 apart, moved so far to the left. */
  const row = (top: number, moved: number) =>
    Array.from({ length: 5 }, (_, n) => {
      const left = 18 + n * 376 - moved
      return { left, right: left + 360, top, bottom: top + 200 }
    })
  const phone = { width: 440, height: 900, above: 0, below: 900 }
  const looked = (moved: number) => lookedAt(row(200, moved), phone)
  // At rest at each of its covers, the last of which stands at the right.
  expect([0, 376, 752, 1128, 1460].map(looked)).toEqual([0, 1, 2, 3, 4])
  // On the way, the next has its turn once more of it is there.
  expect([100, 160, 180].map(looked)).toEqual([0, 0, 1])

  // The page brings the turn from one row to the next, wherever each stands.
  const rows = (above: number) =>
    lookedAt([...row(200 - above, 376), ...row(700 - above, 0)], {
      ...phone,
      above,
      below: 900 - above,
    })
  expect([0, 300, 600].map(rows)).toEqual([1, 5, 5])
})

test('F52-AC18: Given a long page whose first covers stand high, When it is read on, Then the cover near 42% of the screen is looked at soon, and until the page is about to end', () => {
  const covers = list(0, Array<number>(40).fill(1))
  const page = 40 * 140
  expect(at(covers, page, 0)).toBe(0)
  for (let above = 400; above <= page - 1000 - 600; above += 100) {
    const middles = covers.map(({ top }) => Math.abs(top + 50 - above - 420))
    expect(middles[at(covers, page, above)!], `${above}`).toBe(
      Math.min(...middles),
    )
  }
  expect(at(covers, page, page - 1000)).toBe(39)
})

test('F52-AC18: Given the first covers at the very top and the last ones low, When the page is at its beginning and its end, Then they are looked at there all the same', () => {
  const covers = list(0, [1, 1, 1, 1, 1, 1, 1])
  expect(at(covers, 1000 + 60, 0)).toBe(0)
  expect(at(covers, 1000 + 60, 60)).toBe(6)
})

test('F52-AC18: Given a page that all of it is seen of, When it is looked at, Then it is the first cover', () => {
  expect(at(list(200, [1, 1]), 1000, 0)).toBe(0)
  // A phone may say that the page is a little lower than its screen.
  expect(at(list(200, [1, 1]), 980, 0)).toBe(0)
})

test('F52-AC18: Given covers far down a page or read past, When something else is read, Then none is looked at', () => {
  const covers = list(3000, [1, 1])
  expect(turns(covers, 6000)).toEqual([null, 0, 1, null])
  expect(at(covers, 6000, 3000 - 1000)).toBeNull()
  expect(at([], 3000, 500)).toBeNull()
})

test('F52-AC18: Given a page pulled past its edges, When it springs back, Then the first and the last cover stay looked at', () => {
  const covers = list(300, Array<number>(12).fill(1))
  expect(at(covers, 2200, -80)).toBe(0)
  expect(at(covers, 2200, 1280)).toBe(11)
})
