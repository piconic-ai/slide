import { expect, test, vi } from 'vitest'
import { createPageNavController } from './page-nav-controller'
import type { PageNavState } from './page-nav'

function fixture(page: number | null = 1) {
  const report: { page: number | null; total: string | undefined } = {
    page,
    total: '5',
  }
  let state: PageNavState = { kind: 'hidden' }
  let now = 0
  const timers = new Map<() => void, number>()
  const open = vi.fn()
  const preview = vi.fn()
  const nav = createPageNavController({
    read: () => report,
    state: () => state,
    setState: (next) => {
      state = next
    },
    setPreview: preview,
    open,
    schedule(callback, delay) {
      timers.set(callback, now + delay)
      return callback
    },
    cancel(timer: (() => void) | undefined) {
      if (timer) timers.delete(timer)
    },
  })
  function advance(ms: number) {
    now += ms
    for (const [callback, deadline] of timers) {
      if (deadline <= now) {
        timers.delete(callback)
        callback()
      }
    }
  }
  nav.update()
  return { nav, report, state: () => state, open, preview, advance }
}

test('Given a total, when it disappears and returns during the grace period, then the latest report wins', () => {
  const { nav, report, state, advance } = fixture()
  expect(state()).toEqual({ kind: 'seek', page: 1, total: 5 })
  report.page = 2
  report.total = undefined
  nav.update()
  advance(399)
  expect(state()).toEqual({ kind: 'seek', page: 2, total: 5 })
  report.total = '6'
  nav.update()
  advance(1)
  expect(state()).toEqual({ kind: 'seek', page: 2, total: 6 })
})

test('Given a missing total, when the grace period expires, then only the page is shown', () => {
  const { nav, report, state, advance } = fixture()
  report.total = undefined
  nav.update()
  advance(399)
  expect(state().kind).toBe('seek')
  advance(1)
  expect(state()).toEqual({ kind: 'page', page: 1 })
})

test('Given a drag, when a report arrives before release, then the preview holds until the next report', () => {
  const { nav, preview, open, advance } = fixture()
  nav.down(0)
  nav.move(0.5)
  nav.update()
  expect(preview).toHaveBeenLastCalledWith(0.5)
  nav.up(1)
  expect(open.mock.calls).toEqual([[5]])
  advance(799)
  expect(preview).toHaveBeenLastCalledWith(0.5)
  nav.update()
  expect(preview).toHaveBeenLastCalledWith(null)
})

test('Given a released thumb, when no report arrives for 800 ms, then the preview clears', () => {
  const { nav, preview, advance } = fixture()
  nav.down(1)
  nav.up(1)
  advance(799)
  expect(preview).toHaveBeenLastCalledWith(1)
  advance(1)
  expect(preview).toHaveBeenLastCalledWith(null)
})

test('Given a pending release, when another drag starts and is canceled, then only cancel clears its preview', () => {
  const { nav, preview, open, advance } = fixture()
  nav.down(0)
  nav.up(0)
  nav.down(1)
  advance(800)
  expect(preview).toHaveBeenLastCalledWith(1)
  nav.cancel()
  nav.move(0.5)
  expect(preview).toHaveBeenLastCalledWith(null)
  expect(open.mock.calls).toEqual([[1]])
})

test('Given a drag, when the page becomes unknown and the pointer lifts, then the slider hides and release clears without opening', () => {
  const { nav, state, report, preview, open } = fixture()
  nav.down(1)
  report.page = null
  nav.update()
  expect(state()).toEqual({ kind: 'hidden' })
  nav.up(1)
  expect(preview).toHaveBeenLastCalledWith(null)
  expect(open).not.toHaveBeenCalled()
})

const unmodified = { altKey: false, ctrlKey: false, metaKey: false }

test.each([
  [1, 'ArrowLeft', 1],
  [1, 'ArrowRight', 2],
  [1, 'Home', 1],
  [1, 'End', 5],
  [5, 'ArrowLeft', 4],
  [5, 'ArrowRight', 5],
  [5, 'Home', 1],
  [5, 'End', 5],
] as const)(
  'Given page %i, when pressing %s, then the key is handled and page %i opens',
  (page, key, target) => {
    const { nav, open } = fixture(page)
    expect(nav.key(key, unmodified)).toBe(true)
    expect(open.mock.calls).toEqual([[target]])
  },
)

test.each([
  [1, 'Home', { altKey: true }],
  [1, 'Home', { ctrlKey: true }],
  [1, 'Home', { metaKey: true }],
  [1, 'Tab', {}],
  [null, 'Home', {}],
] as const)(
  'Given page %s, when pressing %s with %j, then the key is ignored',
  (page, key, modifiers) => {
    const { nav, open } = fixture(page)
    expect(nav.key(key, { ...unmodified, ...modifiers })).toBe(false)
    expect(open).not.toHaveBeenCalled()
  },
)

test('Given pending grace and release timers, when disposed, then neither changes the display', () => {
  const { nav, report, advance, state, preview } = fixture()
  report.total = undefined
  nav.update()
  nav.down(1)
  nav.up(1)
  nav.dispose()
  advance(800)
  expect(state().kind).toBe('seek')
  expect(preview).toHaveBeenLastCalledWith(1)
})
