import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import {
  keepProfileTabInView,
  revealProfileTab,
  revealReachedTab,
} from './profile-tabs-client'

type Open = { at: number; width: number }

/**
 * A strip, scrolled to 35, whose links are `scrollWidth` wide together. The
 * open one stands `at` from the beginning of them.
 */
class Strip extends EventTarget {
  #left = 35
  readonly getBoundingClientRect = vi.fn(() => ({
    left: 20,
    width: this.clientWidth,
  }))
  constructor(
    readonly clientWidth: number,
    public scrollWidth: number,
    readonly open: Open | null,
  ) {
    super()
  }
  get scrollLeft() {
    return this.#left
  }
  set scrollLeft(to: number) {
    const end = this.scrollWidth - this.clientWidth
    this.#left = Math.max(0, Math.min(to, end))
  }
  querySelector(selector: string) {
    const { open } = this
    if (selector !== '[aria-current="page"]' || !open) return null
    const left = 20 + open.at - this.#left
    return { getBoundingClientRect: () => ({ left, width: open.width }) }
  }
  /** The links change width, and the browser keeps the strip on them. */
  grow(to: number, at: number) {
    this.scrollWidth = to
    this.open!.at = at
    this.scrollLeft = this.#left
  }
  readonly children = [{}, {}]
}
const strip = (width: number, scrollWidth: number, open: Open | null) =>
  new Strip(width, scrollWidth, open)
const element = (row: Strip) => row as unknown as HTMLElement

test.each([
  [320, 320, { at: 45, width: 80 }],
  [320, 600, null],
] as const)(
  'Given a %ipx strip with %ipx of links and no off-screen selection, then mounting leaves the existing scroll position alone',
  (width, scrollWidth, open) => {
    const row = strip(width, scrollWidth, open && { ...open })
    revealProfileTab(element(row))
    expect(row.scrollLeft).toBe(35)
    expect(row.getBoundingClientRect).not.toHaveBeenCalled()
  },
)

test.each([
  ['to its right', 415, 305],
  ['to its left', 115, 5],
  ['at the end of the links', 620, 400],
])(
  'Given a partially scrolled strip, when the chosen tab is %s, then its centre moves to the middle of the strip, or as near as it goes',
  (_, at, left) => {
    const row = strip(300, 700, { at, width: 80 })
    revealProfileTab(element(row))
    expect(row.scrollLeft).toBe(left)
  },
)

describe('F21-AC66: Given a strip shown before the faces of the service have come', () => {
  const watched = new Set<object>()
  let widthsChange = () => {}
  beforeEach(() => {
    watched.clear()
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(act: () => void) {
          widthsChange = () => watched.size && act()
        }
        observe = (link: object) => watched.add(link)
        disconnect = () => watched.clear()
      },
    )
  })
  afterEach(() => vi.unstubAllGlobals())

  /** The last of six tabs is open, so the strip stands at its end (400). */
  function opened() {
    const row = strip(300, 700, { at: 620, width: 80 })
    const leave = keepProfileTabInView(element(row))
    expect(row.scrollLeft).toBe(400)
    expect(watched).toEqual(new Set(row.children))
    return { row, leave }
  }

  test('When they come and the links grow wider, Then the open tab is brought into view again', () => {
    const { row } = opened()
    row.grow(760, 680)
    widthsChange()
    expect(row.scrollLeft).toBe(460)
  })

  test.each([
    ['at once', () => {}],
    ['one after another', () => widthsChange()],
  ])(
    'When the links grow narrow and wide again %s, and the browser moves the strip back for it, Then the open tab is brought into view again',
    (_, meanwhile) => {
      const { row } = opened()
      row.grow(500, 420)
      row.dispatchEvent(new Event('scroll'))
      expect(row.scrollLeft).toBe(200)
      meanwhile()
      row.grow(760, 680)
      widthsChange()
      expect(row.scrollLeft).toBe(460)
    },
  )

  test.each([
    ['wheel', 'scroll'],
    ['touchstart', 'scroll'],
    ['pointerdown', 'scroll'],
    ['focusin'],
  ])(
    'When the reader has moved the strip, as is told by %s, Then it stays where they left it',
    (...told) => {
      const { row } = opened()
      row.scrollLeft = 12
      for (const type of told) row.dispatchEvent(new Event(type))
      row.grow(760, 680)
      widthsChange()
      expect(row.scrollLeft).toBe(12)
    },
  )

  test('When the reader scrolls the page with the strip under their finger, Then the open tab is brought into view all the same', () => {
    const { row } = opened()
    row.dispatchEvent(new Event('touchstart'))
    row.grow(760, 680)
    widthsChange()
    expect(row.scrollLeft).toBe(460)
  })

  test('When the strip is taken away, Then nothing is watched any more', () => {
    opened().leave()
    expect(watched.size).toBe(0)
  })
})

test.each([
  ['the keyboard', true, 1],
  ['a press', false, 0],
] as const)(
  'F21-AC66: Given a link reached with %s, When it takes the focus, Then it is brought all the way into the strip only for the keyboard',
  (_, seen, times) => {
    const link = { matches: () => seen, scrollIntoView: vi.fn() }
    revealReachedTab({ target: link } as unknown as FocusEvent)
    expect(link.scrollIntoView).toHaveBeenCalledTimes(times)
  },
)
