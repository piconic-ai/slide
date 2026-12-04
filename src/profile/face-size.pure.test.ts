import { describe, expect, test } from 'vitest'
import {
  faceSizeOf,
  faceSrcset,
  faceSrcsetOf,
  smallFacePath,
} from './face-size'

describe('F28-AC123: the small copy of a face', () => {
  test.each([
    ['96', 'small'],
    [undefined, 'large'],
    ['', 'large'],
    ['256', 'large'],
    ['96 ', 'large'],
    ['096', 'large'],
    ['48', 'large'],
  ] as const)(
    'Given s=%s, When the size asked for is read, Then it is %s',
    (asked, size) => {
      expect(faceSizeOf(asked)).toBe(size)
    },
  )

  test('Given a versioned address, When the small copy is asked for, Then the size is added to its query', () => {
    expect(smallFacePath('/avatars/u1?v=u5')).toBe('/avatars/u1?v=u5&s=96')
  })

  test('Given an address without a query, When the small copy is asked for, Then the size starts the query', () => {
    expect(smallFacePath('/avatars/u1')).toBe('/avatars/u1?s=96')
  })

  test('Given a versioned address, When both copies are listed, Then the small one is 96 wide and the address as given is 256 wide', () => {
    expect(faceSrcset('/avatars/u1?v=g9')).toBe(
      '/avatars/u1?v=g9&s=96 96w, /avatars/u1?v=g9 256w',
    )
  })
})

test('F28-AC123: Given no address, When both copies are listed, Then there is no srcset', () => {
  expect(faceSrcsetOf(null)).toBeUndefined()
  expect(faceSrcsetOf(undefined)).toBeUndefined()
  expect(faceSrcsetOf('')).toBeUndefined()
  expect(faceSrcsetOf('/avatars/u1?v=n')).toBe(faceSrcset('/avatars/u1?v=n'))
})
