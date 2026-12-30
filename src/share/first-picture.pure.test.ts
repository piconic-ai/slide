import { expect, test } from 'vitest'
import { firstPicture } from './first-picture'

const shared = { id: 'abc', coverPath: null }
const read = { page: null, isPreview: false }

test.each([
  ['their address', read],
  ['the address of their first page', { ...read, page: 1 }],
])(
  'F03-AC290: Given slides opened by %s, When their place is waiting for them, Then it has the first page as the service takes it',
  (_, how) => {
    expect(firstPicture(shared, how)).toBe('/covers/small/960/abc.webp')
  },
)

test.each([
  ['another page', shared, { ...read, page: 2 }],
  ['a cover of their own', { ...shared, coverPath: 'og.png' }, read],
  ['their author alone to see them', shared, { ...read, isPreview: true }],
])(
  'F03-AC290: Given slides with %s, When their place is waiting for them, Then it is left white',
  (_, deck, how) => {
    expect(firstPicture(deck, how)).toBeNull()
  },
)
