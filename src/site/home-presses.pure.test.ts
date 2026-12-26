import { expect, test } from 'vitest'
import {
  HOME_PRESSES_KEPT,
  pressesOf,
  withoutPresses,
  withPress,
} from './home-presses'

const at = (path: string) => new URL(path, 'https://slide.example')

test('F53-AC11: Given an address, When "show more" is pressed for slides, posters and slides, Then it tells them in that order, beside what it said before', () => {
  const after = (['slides', 'posters', 'slides'] as const).reduce(
    withPress,
    at('/?lang=en'),
  )
  expect(after.href).toBe('https://slide.example/?lang=en&more=sps')
  expect(pressesOf(after)).toEqual(['slides', 'posters', 'slides'])
  expect(withoutPresses(after).href).toBe('https://slide.example/?lang=en')
})

test('F53-AC11: Given more presses than are kept, When they are told, Then the first ones stay', () => {
  let address = withPress(at('/'), 'posters')
  for (let n = 0; n < 2 * HOME_PRESSES_KEPT; n += 1)
    address = withPress(address, 'slides')
  expect(pressesOf(address)).toHaveLength(HOME_PRESSES_KEPT)
  expect(pressesOf(address)[0]).toBe('posters')
  expect(pressesOf(at(`/?more=${'p'.repeat(999)}`))).toHaveLength(
    HOME_PRESSES_KEPT,
  )
})

test.each(['/', '/?more=', '/?more=px', '/?more=P', '/?more=%F0%9F%8E%89'])(
  'F53-AC11: Given %s, which nobody was led to, When it is read, Then it tells of no press',
  (path) => expect(pressesOf(at(path))).toEqual([]),
)
