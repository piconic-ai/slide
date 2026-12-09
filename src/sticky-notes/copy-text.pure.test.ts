import { expect, test } from 'vitest'
import {
  buildCopyText,
  dialogCopyText,
  endCardCopyText,
  listCopyText,
  type CopySource,
} from './copy-text'

const source: CopySource = {
  lang: 'ja',
  memo: 'note',
  title: 'Slides',
  page: 1,
  url: 'https://example.org/slides?page=1',
}

test('Given page 1 in Japanese, when copied, then the source follows the memo', () => {
  expect(buildCopyText(source)).toBe(`note\n— Slides 1 ページ ${source.url}`)
})

test('Given a large page in English, when copied, then the source includes its number', () => {
  const url = 'https://example.org/slides?page=9999'
  expect(buildCopyText({ ...source, lang: 'en', page: 9999, url })).toBe(
    `note\n— Slides, page 9999 ${url}`,
  )
})

test.each<CopySource['lang']>(['ja', 'en'])(
  'Given an external slide in %s, when copied, then only its title and URL follow the dash',
  (lang) => {
    const url = 'https://example.org/slides'
    expect(buildCopyText({ ...source, lang, page: null, url })).toBe(
      `note\n— Slides ${url}`,
    )
  },
)

test('Given a multiline memo and title, when copied, then only title whitespace changes', () => {
  const memo = '  first\n\nsecond\t '
  const title = ' A  &\tB <C>\n"D" '
  expect(buildCopyText({ ...source, memo, title })).toBe(
    `${memo}\n— A & B <C> "D" 1 ページ ${source.url}`,
  )
})

test.each(['', ' \t\n'])(
  'Given a blank memo %j, when copied, then the text starts with the source',
  (memo) => {
    expect(buildCopyText({ ...source, memo })).toBe(
      `— Slides 1 ページ ${source.url}`,
    )
  },
)

test.each(['', '\n \t'])(
  'Given a blank title %j, when copied, then only the URL follows the dash',
  (title) => {
    expect(buildCopyText({ ...source, title })).toBe(`note\n— ${source.url}`)
  },
)

test('Given an end card, when copied, then its draft cites the last page and shared URL', () => {
  const url = 'https://slides.test/@alice/talk/5'
  expect(endCardCopyText(source, 'draft', 5, url)).toBe(
    'draft\n— Slides 5 ページ ' + url,
  )
})

test('Given a viewer dialog, when copied, then its reported page path or external address supplies the URL', () => {
  const origin = 'https://slides.test'
  const path = '/@alice/talk/3'
  expect(dialogCopyText(source, 'draft', 3, path, origin)).toBe(
    'draft\n— Slides 3 ページ ' + origin + path,
  )
  const externalKey = 'https://external.test/talk'
  expect(
    dialogCopyText({ ...source, externalKey }, 'draft', null, path, origin),
  ).toBe('draft\n— Slides ' + externalKey)
})

test('Given a list row, when copied, then its page and URL accompany the current draft', () => {
  expect(
    listCopyText(
      { ...source, page: 4, url: '/deck/4' },
      'edited',
      'https://slides.test',
    ),
  ).toBe('edited\n— Slides 4 ページ https://slides.test/deck/4')
})
