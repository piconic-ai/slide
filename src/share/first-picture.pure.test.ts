import { expect, test } from 'vitest'
import { firstPicture } from './first-picture'

const shared = { id: 'abc', coverPath: null }
const read = { page: null, isPreview: false, isLedHere: false }

test.each([
  ['their address', read, 'eager'],
  ['the address of their first page', { ...read, page: 1 }, 'eager'],
  ['a link of ours', { ...read, isLedHere: true }, 'lazy'],
])(
  'F03-AC290: Given slides opened by %s, When their place is waiting for them, Then it has the first page as the service takes it',
  (_, how, loading) => {
    const src = '/covers/small/960/abc.webp'
    expect(firstPicture(shared, how)).toEqual({ src, loading })
  },
)

test('F50-AC301: Given slides that are in the language of their reader from the start, When their place is waiting for them, Then the picture is in it, too', () => {
  const src = '/covers/small/960/en/abc.webp'
  expect(firstPicture(shared, { ...read, language: 'en' })?.src).toBe(src)
})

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
