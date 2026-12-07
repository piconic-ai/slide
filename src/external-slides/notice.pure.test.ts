import { describe, expect, test } from 'vitest'
import { parseAvailableAt } from './notice'

describe('the time a refused registration names', () => {
  test('F42-AC32: Given the seconds in the address, When they are read, Then they are the time', () => {
    expect(parseAvailableAt('1764212640')).toBe(1764212640)
  })
  test.each([
    undefined,
    '',
    '0',
    '-5',
    '1.5',
    'soon',
    '1e400',
    '9007199254740993',
  ])(
    'F42-AC32: Given %j in the address, When it is read, Then no time is named',
    (value) => {
      expect(parseAvailableAt(value)).toBeUndefined()
    },
  )
})
