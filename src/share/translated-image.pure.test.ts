import { expect, test } from 'vitest'
import {
  translatedImagePath,
  imageAction,
  imageDistance,
  inOwnWords,
} from './translated-image'

const id = '12345678-1234-4123-8123-123456789abc'
const cover = `/covers/${id}.jpg`
const english = `/covers/en/${id}.jpg`

test.each([
  [cover, english],
  [`/covers/${id.toUpperCase()}.jpg`, english],
  ['', null],
  ['/covers/bad.jpg', null],
  [cover.replace('8123', '0123'), null],
  [`https://other.test${cover}`, null],
  [`https://author.test${cover}`, null],
  // A page of slides, which an article shows (F50-AC319).
  [`/covers/${id}/3.jpg`, `/covers/en/${id}/3.jpg`],
  [`/covers/${id}/0.jpg`, null],
  [`/covers/${id}/201.jpg`, null],
  [`/covers/en/${id}/3.jpg`, null],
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
  'F50-AC238: Given source %j, When it is parsed, Then only a generated cover or page yields distinct translated paths',
  (src, expected) => {
    expect(translatedImagePath(src, 'en')).toBe(expected)
    expect(translatedImagePath(src, 'ja')).toBe(
      expected?.replace('/en/', '/ja/') ?? null,
    )
  },
)

test.each(['en', 'ja'] as const)(
  'F50-AC300: Given pictures of slides in %s, alone or in a choice of two, When their own words are wanted, Then each is the picture that the other was made for',
  (language) => {
    const both = [480, 960].map((width) => `/covers/small/${width}/${id}.webp`)
    const translated = (src: string) => translatedImagePath(src, language)!
    for (const src of [cover, `/covers/${id}/3.jpg`, ...both])
      expect(inOwnWords(translated(src))).toBe(src)
    const choice = (from: (src: string) => string) =>
      both.map((src, n) => `${from(src)} ${n + 1}x`).join(', ')
    expect(inOwnWords(choice(translated))).toBe(choice((src) => src))
  },
)

test.each([
  '',
  cover,
  `/covers/small/480/${id}.webp`,
  '/covers/small/480/external-talk/7',
  `https://other.test${english}`,
  `/covers/fr/${id}.jpg`,
  '/content/covers/en/one.jpg',
])(
  'F50-AC300: Given %j, which is no picture in the language of a reader, When its own words are wanted, Then it stays',
  (src) => {
    expect(inOwnWords(src)).toBe(src)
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
