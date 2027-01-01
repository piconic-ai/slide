import { afterEach, beforeEach, expect, test, vi } from 'vitest'

/** A row by its first slide, and how far it has been moved. */
type Row = { first: string | null; scrollLeft: number }

const kept = new Map<string, string>()
beforeEach(() => {
  kept.clear()
  vi.stubGlobal('sessionStorage', {
    getItem: (name: string) => kept.get(name) ?? null,
    setItem: (name: string, value: string) => kept.set(name, value),
  })
})
afterEach(() => vi.unstubAllGlobals())

/** A document that has read the page with these rows. */
async function read(rows: Row[]) {
  vi.stubGlobal('document', {
    querySelectorAll: () =>
      rows.map((row) =>
        Object.assign(row, {
          // Other links of a card may stand before that of its slide.
          querySelector: (selector: string) => {
            const href = selector === 'a.slide' ? row.first : '/@author'
            return href === null ? null : { getAttribute: () => href }
          },
        }),
      ),
  })
  vi.resetModules()
  return import('./slide-rows-client')
}
const places = (rows: Row[]) => rows.map(({ scrollLeft }) => scrollLeft)

test('F53-AC22: Given rows that the reader has moved, When the page is read again, Then each stands where it was, a row that begins with another slide by now stands at its beginning, and other pages know nothing of it', async () => {
  const before = await read([
    { first: '/a', scrollLeft: 0 },
    { first: '/b', scrollLeft: 382 },
    { first: '/c', scrollLeft: 764 },
    { first: null, scrollLeft: 0 },
  ])
  before.keepRows('top')

  const rows = ['/new', '/c', '/a', '/b'].map((first) => ({
    first,
    scrollLeft: 0,
  }))
  const after = await read(rows)
  after.putRows('another')
  expect(places(rows)).toEqual([0, 0, 0, 0])
  after.putRows('top')
  expect(places(rows)).toEqual([0, 764, 0, 382])
})

test('F53-AC22: Given two gatherings that begin with the same slide, When the page is read again, Then each row stands where that one was', async () => {
  const before = await read([
    { first: '/a', scrollLeft: 0 },
    { first: '/a', scrollLeft: 382 },
    { first: '/b', scrollLeft: 764 },
  ])
  before.keepRows('top')
  const rows = ['/a', '/a', '/a', '/b'].map((first) => ({
    first,
    scrollLeft: 0,
  }))
  ;(await read(rows)).putRows('top')
  expect(places(rows)).toEqual([0, 382, 0, 764])
})

test('F53-AC22: Given something else where the rows are kept, When the page is read, Then its rows stand at their beginning', async () => {
  for (const places of ['"far"', '["/a"]', '[["/a", "far"]]', '{}', 'null']) {
    kept.set('slide:rows', `[["top", ${places}]]`)
    const rows = [{ first: '/a', scrollLeft: 0 }]
    ;(await read(rows)).putRows('top')
    expect(rows[0]!.scrollLeft, places).toBe(0)
  }
})
