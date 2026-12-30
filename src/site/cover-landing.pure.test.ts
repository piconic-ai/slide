import { expect, test } from 'vitest'
import { LANDING, LANDING_MS, landingSize } from './cover-landing'

/** How much it grows in a millisecond around a moment. */
const speed = (at: number) => (landingSize(at + 1) - landingSize(at - 1)) / 2

test('F03-AC292: Given a cover that is there, When the slide comes forward, Then it pops to a third at once, stretches slowly, and snaps to its whole size within half a second', () => {
  expect(LANDING_MS).toBe(480)
  expect(landingSize(0)).toBeCloseTo(0.11, 6)
  expect(landingSize(110)).toBeCloseTo(0.34, 6)
  expect(landingSize(370)).toBeCloseTo(0.442, 6)
  expect(landingSize(LANDING_MS)).toBeCloseTo(1, 6)

  // Fast, then slow and even, then faster and faster until the very end.
  expect(speed(10)).toBeGreaterThan(8 * speed(240))
  expect(speed(150)).toBeCloseTo(speed(330), 6)
  expect(speed(420)).toBeGreaterThan(3 * speed(240))
  expect(speed(478)).toBeGreaterThan(speed(420))
})

test('F03-AC292: Given the way of a slide that comes forward, When it is read from step to step, Then it never goes back and never passes its place', () => {
  expect(LANDING[0]).toBe(0)
  expect(LANDING.at(-1)).toBe(1)
  for (const [step, at] of LANDING.entries())
    expect(at).toBeGreaterThanOrEqual(LANDING[Math.max(0, step - 1)]!)
  // Past the end it stays where it is.
  expect(landingSize(LANDING_MS + 500)).toBeCloseTo(1, 6)
})
