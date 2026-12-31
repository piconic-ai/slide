import { expect, test } from 'vitest'
import { smallCoverPath, smallCoverSources } from './small-cover-path'

const cover = { kind: 'deployment', id: 'one' } as const

test('F50-AC300: Given a deployment, When its cover has a language or none, Then the path names only the selected language', () => {
  expect(smallCoverPath(cover, 480)).toBe('/covers/small/480/one.webp')
  expect(smallCoverPath({ ...cover, language: 'ja' }, 960)).toBe(
    '/covers/small/960/ja/one.webp',
  )
})

test('F50-AC300: Given a cover that is kept in the language of the reader, When it is offered in two widths, Then both are in that language', () => {
  expect(smallCoverSources({ ...cover, language: 'en' }, '240px')).toEqual({
    src: '/covers/small/480/en/one.webp',
    srcset:
      '/covers/small/480/en/one.webp 480w, /covers/small/960/en/one.webp 960w',
    sizes: '240px',
  })
})
