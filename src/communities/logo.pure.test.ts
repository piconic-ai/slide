import { expect, test } from 'vitest'
import { initialOf } from './logo'

test.each([
  ['kanagawa.pm', 'K'],
  ['  hono', 'H'],
  ['東京', '東'],
  ['👨‍👩‍👧 family', '👨‍👩‍👧'],
  ['', ''],
])(
  'F30-AC24: Given the name %j, When its initial is taken, Then it is %j',
  (name, initial) => {
    expect(initialOf(name)).toBe(initial)
  },
)
