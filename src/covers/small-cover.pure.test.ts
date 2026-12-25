import { expect, test } from 'vitest'
import { shotUrl } from './shot'
import {
  isOutside,
  isPixels,
  outsideCoverName,
  parseSmallCover,
  parseSmallCoverUrl,
  smallCoverName,
} from './small-cover'
import {
  SMALL_COVER_WIDTHS,
  smallCoverPath,
  smallCoverSources,
} from './small-cover-path'

const id = '0f8fad5b-d9cb-469f-a165-70867728950e'
const source = shotUrl({ kind: 'cover', deploymentId: id })

test.each(SMALL_COVER_WIDTHS)(
  'F44-AC52: Given a deployment, When its cover %i wide is asked for, Then its path names both, and reads back as both',
  (width) => {
    const path = smallCoverPath({ kind: 'deployment', id }, width)
    expect(path).toBe(`/covers/small/${width}/${id}.webp`)
    const [wide, file] = path.split('/').slice(-2)
    expect(parseSmallCover(wide!, file!)).toEqual({ width, deploymentId: id })
  },
)

test('F44-AC52: Given the cover of a slide a community listed, When an image is to show it, Then the browser may choose between both widths', () => {
  const path = '/covers/small/480/external-talk/12'
  const cover = { kind: 'external-talk', id: 12 } as const
  expect(smallCoverSources(cover, '50vw')).toEqual({
    src: '/covers/small/480/external-talk/12',
    srcset:
      '/covers/small/480/external-talk/12 480w, /covers/small/960/external-talk/12 960w',
    sizes: '50vw',
  })
  // Never shown wider than the small one is for: there is nothing to choose.
  expect(smallCoverSources(cover, null)).toEqual({
    src: '/covers/small/480/external-talk/12',
  })
})

test.each([
  ['a width that is not made', '481', `${id}.webp`],
  ['a width written otherwise', '0480', `${id}.webp`],
  ['no width', '', `${id}.webp`],
  ['another kind of file', '480', `${id}.jpg`],
  ['a name that is no deployment', '480', 'talk.webp'],
  ['no name', '480', '.webp'],
])('Given %s, When the path is read, Then it names no cover', (_, w, file) => {
  expect(parseSmallCover(w, file)).toBeNull()
})

test('Given a cover and a width, When it is named, Then the internal URL reads back as both and holds the revision of the cover, and a reader is told only a digest', async () => {
  const { url, tag } = await smallCoverName(source, 480)

  expect(parseSmallCoverUrl(url)).toEqual({ source, width: 480 })
  expect(url).toContain(encodeURIComponent('/v2/'))
  expect(tag).toMatch(/^s1\/480\/[0-9a-f]{64}$/)
  for (const naming of [
    smallCoverName(source, 960),
    smallCoverName(source + '/2', 480),
  ]) {
    const other = await naming
    expect(other.url).not.toBe(url)
    expect(other.tag).not.toBe(tag)
  }
})

test.each([
  [
    'another host',
    `https://slide.example/s1/480/${encodeURIComponent(source)}`,
  ],
  ['an old revision', `https://small-covers.internal/s0/480/a`],
  ['a width that is not made', `https://small-covers.internal/s1/100/a`],
  ['no cover', 'https://small-covers.internal/s1/480/'],
  ['a week that is none', 'https://small-covers.internal/s1/480/a/b'],
  ['a part too many', 'https://small-covers.internal/s1/480/a/1/b'],
  ['a query', 'https://small-covers.internal/s1/480/a?b'],
  ['a broken escape', 'https://small-covers.internal/s1/480/%E0%A4%A'],
])(
  'Given %s, When an internal URL is read, Then it names no cover',
  (_, url) => {
    expect(parseSmallCoverUrl(url)).toBeNull()
  },
)

const bytes = (...parts: (string | number)[]) =>
  Uint8Array.from(
    parts.flatMap((part) =>
      typeof part === 'number'
        ? [part]
        : [...part].map((character) => character.charCodeAt(0)),
    ),
  )
test.each([
  ['a JPEG', bytes(0xff, 0xd8, 0xff, 0xe0, 'JFIF'), true],
  ['a PNG', bytes(0x89, 'PNG', 13, 10, 26, 10, 'IHDR'), true],
  ['a GIF', bytes('GIF89a'), true],
  ['a WebP', bytes('RIFF', 1, 2, 3, 4, 'WEBPVP8 '), true],
  ['a sound in the same wrapping', bytes('RIFF', 1, 2, 3, 4, 'WAVE'), false],
  ['a drawing', bytes('<svg xmlns="http://www.w3.org/2000/svg">'), false],
  ['a page', bytes('<!doctype html>'), false],
  ['a cut-off picture', bytes(0xff, 0xd8), false],
  ['nothing', bytes(), false],
])(
  'Given %s, When its first bytes are read, Then pixels are %s',
  (_, head, is) => {
    expect(isPixels(head)).toBe(is)
  },
)

test('Given the addresses covers come from, When asked which are on another site, Then those the caches answer to are not', () => {
  expect(isOutside('https://images.example/cover.png')).toBe(true)
  expect(isOutside(source)).toBe(false)
  expect(isOutside('https://content-files.internal/v1/a/b/c')).toBe(false)
  expect(isOutside('no address')).toBe(true)
})

test('Given an image on another site, When its small cover is named, Then both names tell address, width and week apart, and a reader is not told the address', async () => {
  const image = 'https://images.example/' + 'long/'.repeat(500)
  const week = 7 * 24 * 60 * 60 * 1000
  const { url, tag } = await outsideCoverName(image, 480, 100 * week)

  expect(parseSmallCoverUrl(url)).toEqual({ source: image, width: 480 })
  expect(tag).toMatch(/^s1\/480\/[0-9a-f]{64}\/100$/)
  expect(await outsideCoverName(image, 480, 101 * week - 1)).toEqual({
    url,
    tag,
  })
  for (const naming of [
    outsideCoverName(image, 480, 101 * week),
    outsideCoverName(image, 960, 100 * week),
    outsideCoverName(image + '?', 480, 100 * week),
  ]) {
    const other = await naming
    expect(other.url).not.toBe(url)
    expect(other.tag).not.toBe(tag)
  }
})
