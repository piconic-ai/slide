import { describe, expect, test, vi } from 'vitest'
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
  /** Somebody or something moves the strip, and the browser says so. */
  move(to: number) {
    this.scrollLeft = to
    this.dispatchEvent(new Event('scroll'))
  }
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
  /** The last of six tabs is open, so the strip stands at its end (400). */
  const opened = () => strip(300, 700, { at: 620, width: 80 })

  test('When they come and the links grow wider, Then the open tab is brought into view again', async () => {
    const row = opened()
    await keepProfileTabInView(element(row), async () => row.grow(760, 680))
    expect(row.scrollLeft).toBe(460)
  })

  test('When the links grow narrow and wide again meanwhile, and the browser moves the strip back for it, Then the open tab is brought into view again', async () => {
    const row = opened()
    await keepProfileTabInView(element(row), async () => {
      row.grow(500, 420)
      row.dispatchEvent(new Event('scroll'))
      expect(row.scrollLeft).toBe(200)
      row.grow(760, 680)
    })
    expect(row.scrollLeft).toBe(460)
  })

  test.each([
    ['before the links changed width', (row: Strip) => row, 12],
    [
      'after the links changed width',
      (row: Strip) => {
        row.grow(760, 680)
        return row
      },
      12,
    ],
  ])(
    'When the reader has moved the strip %s, Then it stays where the reader left it',
    async (_, change, to) => {
      const row = opened()
      await keepProfileTabInView(element(row), async () => change(row).move(to))
      expect(row.scrollLeft).toBe(to)
    },
  )

  test('When the first tab is open and the reader has moved the strip to its end at once, Then it stays there', async () => {
    const row = strip(300, 620, { at: 0, width: 80 })
    await keepProfileTabInView(element(row), async () => {
      row.grow(660, 0)
      row.move(1000)
    })
    expect(row.scrollLeft).toBe(360)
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
