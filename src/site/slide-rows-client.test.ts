import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const kept = new Map<string, string>()
beforeEach(() => {
  kept.clear()
  vi.stubGlobal('sessionStorage', {
    getItem: (name: string) => kept.get(name) ?? null,
    setItem: (name: string, value: string) => kept.set(name, value),
  })
  vi.stubGlobal('getComputedStyle', () => ({ paddingLeft: '18px' }))
})
afterEach(() => vi.unstubAllGlobals())

/**
 * A row of cards so wide and 16 apart, under a heading that leads somewhere, or nowhere:
 * then its own name follows "#". A slide whose name begins with "-" is hidden.
 */
function row(
  heading: string,
  slides: readonly string[],
  wide = 316,
  scrollLeft = 0,
  screen = 390,
) {
  const link = (href: string) => ({ getAttribute: () => href })
  const element = {
    scrollLeft,
    scrollWidth: 36 + slides.length * (wide + 16) - 16,
    clientWidth: screen,
    getBoundingClientRect: () => ({ left: 0, right: screen }),
    closest: () =>
      heading.startsWith('#') ? null : { querySelector: () => link(heading) },
    getAttribute: () => heading.slice(1),
    children: [] as unknown[],
    scrollBy({ left }: { left: number }) {
      const end = element.scrollWidth - element.clientWidth
      element.scrollLeft = Math.min(element.scrollLeft + left, end)
    },
  }
  const shown = slides.filter((slide) => !slide.startsWith('-'))
  element.children = slides.map((slide) => {
    const at = shown.indexOf(slide)
    const left = () => 18 + at * (wide + 16) - element.scrollLeft
    return {
      parentElement: element,
      getClientRects: () => (at < 0 ? [] : [{}]),
      getBoundingClientRect: () =>
        at < 0 ? { left: 0, right: 0 } : { left: left(), right: left() + wide },
      // The name of the author may lead to them before the slide does.
      querySelector: (selector: string) =>
        link(selector === 'a.slide' ? slide : '/@author'),
    }
  })
  return element
}
type Row = ReturnType<typeof row>

/** A document that has read the page with these rows. */
async function read(rows: readonly Row[]) {
  const heard: Record<string, (event: { target: unknown }) => void> = {}
  vi.stubGlobal('document', {
    querySelectorAll: () => rows,
    addEventListener: (name: string, listener: () => void) =>
      (heard[name] = listener),
  })
  vi.resetModules()
  return { ...(await import('./slide-rows-client')), heard }
}
const places = (rows: readonly Row[]) =>
  rows.map(({ scrollLeft }) => scrollLeft)

test('F53-AC22: Given rows that the reader has moved, When the page is read again, Then each stands at the slide where it was, and other pages know nothing of it', async () => {
  const before = await read([
    row('/one', ['/a', '/b', '/c']),
    row('/two', ['/a', '/b', '/c'], 316, 332),
    row('#new', ['-/x', '/c', '/d', '/e'], 316, 664),
  ])
  before.keepRows('top')

  const rows = [
    row('/one', ['/a', '/b', '/c']),
    row('/two', ['/a', '/b', '/c']),
    row('#new', ['-/x', '/c', '/d', '/e']),
  ]
  const after = await read(rows)
  after.putRows('another')
  expect(places(rows)).toEqual([0, 0, 0])
  after.putRows('top')
  expect(places(rows)).toEqual([0, 332, 664])
})

test('F53-AC22: Given slides that were added meanwhile, a slide that is gone and a screen that was turned, When the page is read again, Then the rows stand at the same slides, and where there is none at the beginning', async () => {
  const before = await read([
    row('/one', ['/a', '/b', '/c'], 316, 332),
    row('/two', ['/a', '/b', '/c'], 316, 332),
    row('/three', ['/a', '/b', '/c'], 316, 664),
  ])
  before.keepRows('top')

  const rows = [
    row('/new', ['/a', '/b'], 420),
    row('/one', ['/new', '/a', '/b', '/c'], 420),
    row('/two', ['/a', '/c'], 420),
    row('/three', ['/a', '/b', '/c'], 420),
  ]
  ;(await read(rows)).putRows('top')
  expect(places(rows)).toEqual([0, 2 * 436, 0, 2 * 436])
})

test('F53-AC22: Given lists that come after their page and are taken away before it is left, When the page is read again, Then the row of each stands where it was once it is there', async () => {
  const slides = ['/a', '/b', '/c', '/d']
  const there = [
    row('#cites', slides, 316, 332),
    row('#cited-by', slides, 316, 664),
  ]
  const before = await read(there)
  before.keepRows('slide')
  there.length = 0
  before.keepRows('slide')

  const rows: Row[] = []
  const after = await read(rows)
  after.putRows('slide')
  after.keepRows('slide')
  rows.push(row('#cites', slides), row('#cited-by', slides))
  after.putRows('slide')
  expect(places(rows)).toEqual([332, 664])
  // Once a row has been moved back, it is at its beginning the next time as well.
  rows[0]!.scrollLeft = 0
  after.keepRows('slide')
  const again = [row('#cites', slides), row('#cited-by', slides)]
  ;(await read(again)).putRows('slide')
  expect(places(again)).toEqual([0, 664])
})

test('F53-AC22: Given a screen of 700px and a row at its end, When the page is read again, Then the row stands at its end', async () => {
  const slides = ['/a', '/b', '/c', '/d', '/e']
  // The last slide is whole from 262px on, and the one before begins at -174px.
  const before = await read([row('/one', slides, 420, 1500, 700)])
  before.keepRows('top')

  const rows = [row('/one', slides, 420, 0, 700)]
  ;(await read(rows)).putRows('top')
  expect(places(rows)).toEqual([1500])
})

test('F53-AC22: Given something else where the rows are kept, When the page is read, Then its rows stand at their beginning', async () => {
  for (const places of ['"far"', '["/one"]', '[["/one", 7]]', '{}', 'null']) {
    kept.set('slide:rows', `[["top", ${places}]]`)
    const only = row('/one', ['/a', '/b'])
    ;(await read([only])).putRows('top')
    expect(only.scrollLeft, places).toBe(0)
  }
})

test('F44-AC60: Given a row of which the edge of the next slide shows, When the focus comes to a slide, Then the keyboard brings all of it, and a finger or a slide that is there already moves nothing', async () => {
  class Element {
    constructor(
      readonly card: unknown,
      readonly byKeyboard: boolean,
    ) {}
    matches = () => this.byKeyboard
    closest = () => this.card
  }
  vi.stubGlobal('Element', Element)
  const only = row('/one', ['/a', '/b', '/c'])
  const { mountSlideRows, heard } = await read([only])
  mountSlideRows()
  const focus = (at: number, byKeyboard: boolean) =>
    heard.focusin!({
      target: new Element(only.children[at] ?? null, byKeyboard),
    })
  focus(0, true)
  focus(1, false)
  // Something that is in no row, and the window itself.
  focus(7, true)
  heard.focusin!({ target: null })
  expect(only.scrollLeft).toBe(0)
  focus(1, true)
  expect(only.scrollLeft).toBe(332)
})
