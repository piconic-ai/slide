import { expect, test } from 'vitest'
import { dragDepth } from './drag-depth'

/** What was said after each step. */
function after(steps: readonly ('enter' | 'leave' | 'end')[]) {
  let over = false
  const drag = dragDepth((now) => {
    over = now
  })
  return steps.map((step) => {
    drag[step]()
    return over
  })
}

test('F22-AC57: Given a file that crosses the parts of a place, When each is entered before the last is left, Then it is over the place until the last one is left', () => {
  expect(after(['enter', 'enter', 'leave', 'enter', 'leave', 'leave'])).toEqual(
    [true, true, true, true, true, false],
  )
})

test('F22-AC57: Given a file that comes in over one part and goes out at once, When that part is left, Then it is over the place no longer', () => {
  expect(after(['enter', 'leave'])).toEqual([true, false])
})

test('Given a file let go over a part of a part, When the next one comes and goes, Then none of the first is counted', () => {
  expect(after(['enter', 'enter', 'end', 'enter', 'leave'])).toEqual([
    true,
    true,
    false,
    true,
    false,
  ])
})

test('Given a part left that was never entered, When a file comes, Then it is over the place', () => {
  expect(after(['leave', 'enter', 'leave'])).toEqual([false, true, false])
})
