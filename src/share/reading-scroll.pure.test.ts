import { expect, test, vi } from 'vitest'
import { pageNavLabel } from './page-nav'
import { createReadingScrollLabel, currentReadingPage } from './reading-scroll'

test.each([
  { tops: [], area: 0, page: null },
  { tops: [10], area: 0, page: 1 },
  { tops: [-300, -120, 4], area: 0, page: 3 },
  { tops: [-8, 8], area: 0, page: 1 },
  { tops: [-1.5, 1.25], area: 0.25, page: 2 },
  { tops: [NaN, Infinity, -Infinity, 42], area: 40, page: 4 },
  { tops: [NaN, Infinity], area: 0, page: null },
  { tops: [0], area: NaN, page: null },
])(
  'F49-AC19: Given box tops $tops When the area starts at $area Then the current page is $page',
  ({ tops, area, page }) => {
    expect(currentReadingPage(tops, area, false)).toBe(page)
  },
)

test.each([
  { tops: [-400, -200, 0, 200, 400], page: 5 },
  { tops: [0, NaN], page: 2 },
  { tops: [NaN, Infinity], page: null },
  { tops: [], page: null },
])(
  'F49-AC19: Given box tops $tops When at the bottom Then the current page is $page',
  ({ tops, page }) => {
    expect(currentReadingPage(tops, 0, true)).toBe(page)
  },
)

test('F49-AC20: Given a current page When formatting the compact label Then only a known total is included', () => {
  expect(pageNavLabel({ kind: 'seek', page: 3, total: 6 }, true)).toBe('3/6')
  expect(pageNavLabel({ kind: 'page', page: 3 }, true)).toBe('3')
})

type Timer = { at: number; callback: () => void }

function createClock() {
  let now = 0
  const pending = new Set<Timer>()
  return {
    get count() {
      return pending.size
    },
    schedule(callback: () => void, delay: number) {
      const timer = { at: now + delay, callback }
      pending.add(timer)
      return timer
    },
    cancel(timer: Timer | undefined) {
      if (timer) pending.delete(timer)
    },
    advance(ms: number) {
      const end = now + ms
      while (pending.size) {
        const [next] = [...pending].sort((a, b) => a.at - b.at)
        if (next.at > end) break
        now = next.at
        pending.delete(next)
        next.callback()
      }
      now = end
    },
  }
}

function setup() {
  const clock = createClock()
  const show = vi.fn()
  const hide = vi.fn()
  const label = createReadingScrollLabel({
    show,
    hide,
    schedule: clock.schedule,
    cancel: clock.cancel,
  })
  return { show, hide, label, clock }
}

test('F49-AC19 F49-AC21: Given a scroll When 1200ms elapse Then the shown page disappears', () => {
  const { show, hide, label, clock } = setup()
  label.scrolled(3)
  expect(show).toHaveBeenCalledWith(3)
  clock.advance(1199)
  expect(hide).not.toHaveBeenCalled()
  clock.advance(1)
  expect(hide).toHaveBeenCalledTimes(1)
})

test('F49-AC22: Given a pending hide When scrolling again Then the latest page stays for another 1200ms', () => {
  const { show, hide, label, clock } = setup()
  label.scrolled(2)
  clock.advance(1000)
  label.scrolled(1)
  expect(show).toHaveBeenLastCalledWith(1)
  clock.advance(1199)
  expect(hide).not.toHaveBeenCalled()
  clock.advance(1)
  expect(hide).toHaveBeenCalledTimes(1)
})

test('F49-AC19: Given no current page When scrolling Then nothing is shown or scheduled', () => {
  const { show, label, clock } = setup()
  label.scrolled(null)
  expect(show).not.toHaveBeenCalled()
  expect(clock.count).toBe(0)
})

test('F49-AC21: Given a pending hide When disposed Then the timer is cancelled', () => {
  const { hide, label, clock } = setup()
  label.scrolled(1)
  label.dispose()
  expect(clock.count).toBe(0)
  clock.advance(1200)
  expect(hide).not.toHaveBeenCalled()
})
