import { expect, test } from 'vitest'
import {
  translatedImagePath,
  translatedImagesEnabled,
  imageAction,
  imageDistance,
} from './translated-image'

const id = '12345678-1234-4123-8123-123456789abc'
const cover = `/covers/${id}.jpg`
const english = `/covers/en/${id}.jpg`

test.each([
  ['on', true],
  ['', false],
  ['ON', false],
  ['on ', false],
] as const)(
  'F50-AC237: Given flag %j, When eligibility is checked, Then only on enables covers',
  (flag, expected) => {
    expect(translatedImagesEnabled(flag)).toBe(expected)
  },
)

test.each([
  [cover, english],
  [`/covers/${id.toUpperCase()}.jpg`, english],
  ['', null],
  ['/covers/bad.jpg', null],
  [cover.replace('8123', '0123'), null],
  [`https://other.test${cover}`, null],
  [`https://author.test${cover}`, null],
  [`/covers/${id}/1.jpg`, null],
  [english, null],
  [cover + '?lang=en', null],
  [cover + '#1', null],
  // A cover made small stays as wide.
  [`/covers/small/480/${id}.webp`, `/covers/small/480/en/${id}.webp`],
  [`/covers/small/960/${id}.webp`, `/covers/small/960/en/${id}.webp`],
  [`/covers/small/480/en/${id}.webp`, null],
  ['/covers/small/480/external-talk/7', null],
  [`/covers/small/480/${id}.jpg`, null],
] as const)(
  'F50-AC238: Given source %j, When a cover is parsed, Then only a generated cover yields distinct translated paths',
  (src, expected) => {
    expect(translatedImagePath(src, 'en')).toBe(expected)
    expect(translatedImagePath(src, 'ja')).toBe(
      expected?.replace('/en/', '/ja/') ?? null,
    )
  },
)

test.each([
  [-111, -101, 100, null],
  [-110, -100, 100, 100],
  [10, 20, 100, 0],
  [200, 210, 100, 100],
  [201, 211, 100, null],
  [0, 0, 100, null],
  [1, 0, 100, null],
  [0, 1, 0, null],
] as const)(
  'F50-AC255: Given bounds %i to %i, When measured against %i px, Then both one-screen boundaries are inclusive',
  (top, bottom, height, expected) => {
    expect(imageDistance(top, bottom, height)).toBe(expected)
  },
)

test.each([200, 201, 204, 206, 404, 503])(
  'F50-AC252: Given HTTP %i, When choosing an action, Then only 200 permits decoding',
  (status) => {
    const reason = status === 204 ? 'ineligible' : 'failed'
    expect(imageAction(status)).toEqual(
      status === 200 ? { kind: 'decode' } : { kind: 'original', reason },
    )
  },
)
