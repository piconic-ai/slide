import { getEventListeners } from 'node:events'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { clearTheClock } from './behind-the-clock-client'

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function reader({
  at = 190,
  slides = {} as object | null,
  says = 'data-notes-tab',
} = {}) {
  const view = new EventTarget()
  vi.stubGlobal('window', view)
  let top = at
  const page = {
    querySelector: () =>
      slides && { getBoundingClientRect: () => ({ top }), ...slides },
    hasAttribute: (name: string) => name === says,
  } as unknown as Element
  const ground = { hidden: true } as HTMLElement
  const dispose = clearTheClock(page, ground)
  return {
    ground,
    dispose,
    view,
    moveSlidesTo(to: number) {
      top = to
      view.dispatchEvent(new Event('scroll'))
    },
  }
}

test('F48-AC162: Given slides on their way, When they come to the upper edge and stay there, Then nothing is held at it but them', () => {
  const { ground, moveSlidesTo } = reader()
  for (const top of [80, 12, 0, 0]) {
    moveSlidesTo(top)
    expect(ground.hidden).toBe(true)
  }
})

test.each([
  ['the notes', 'data-notes-tab', 12],
  ['the words, which are back,', 'data-at-edge', 12],
  ['the words, which are back,', 'data-at-edge', -40],
])(
  'F48-AC162: Given slides that are held at the upper edge over %s (%s), When they leave it for %i, Then the ground of the page is there for a moment, and only once',
  (_, says, to) => {
    const { ground, moveSlidesTo } = reader({ says })
    moveSlidesTo(0)
    moveSlidesTo(to)
    expect(ground.hidden).toBe(false)
    vi.runAllTimers()
    expect(ground.hidden).toBe(true)
    moveSlidesTo(2 * to)
    expect(ground.hidden).toBe(true)
  },
)

test('F48-AC162: Given slides that have just left the upper edge, When they are back at it, Then the ground is gone at once, and is there again as they leave', () => {
  const { ground, moveSlidesTo } = reader()
  moveSlidesTo(0)
  moveSlidesTo(12)
  moveSlidesTo(0)
  expect(ground.hidden).toBe(true)
  moveSlidesTo(12)
  vi.advanceTimersByTime(250)
  expect(ground.hidden).toBe(false)
})

test('F48-AC162: Given a page that comes back with its slides at the upper edge, When its first move takes them from it, Then the ground of the page is there for a moment', () => {
  const { ground, moveSlidesTo } = reader({ at: 0 })
  expect(ground.hidden).toBe(true)
  moveSlidesTo(12)
  expect(ground.hidden).toBe(false)
  vi.runAllTimers()
  expect(ground.hidden).toBe(true)
})

test('F48-AC162: Given slides that were not held over notes, When they pass the upper edge with the page, Then nothing is held at it', () => {
  const { ground, moveSlidesTo } = reader({ says: '' })
  for (const top of [4, 0, -4]) {
    moveSlidesTo(top)
    expect(ground.hidden).toBe(true)
  }
})

test('Given a page that is left while the ground is there, When it is disposed of, Then nothing is left to happen', () => {
  const { view, dispose, moveSlidesTo } = reader()
  moveSlidesTo(0)
  moveSlidesTo(12)
  dispose()
  expect(vi.getTimerCount()).toBe(0)
  expect(getEventListeners(view, 'scroll')).toEqual([])
})

test('Given a page without slides, When it is moved, Then nothing listens', () => {
  const { view, dispose } = reader({ slides: null })
  expect(getEventListeners(view, 'scroll')).toEqual([])
  dispose()
})
