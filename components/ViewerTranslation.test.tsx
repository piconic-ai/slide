import { expect, test } from 'vitest'
import { ViewerTranslation } from '@/components/ViewerTranslation'

const copy = {
  ja: {
    notice: '英語から自動翻訳',
    pending: '翻訳しています…',
    original: '原文を表示',
  },
  en: {
    notice: 'Auto-translated from Japanese',
    pending: 'Translating…',
    original: 'Show original',
  },
}

function render(
  target: 'ja' | 'en',
  notice = copy[target].notice,
  expected = true,
) {
  return String(
    ViewerTranslation({
      endpoint: '/translate',
      target,
      maxSentences: 10,
      maxSentenceChars: 100,
      maxTotalChars: 1000,
      notice,
      pending: copy[target].pending,
      original: copy[target].original,
      expected,
    }),
  ).replace(/<!--[\s\S]*?-->/g, '')
}

test.each(['ja', 'en'] as const)(
  'F50-AC266: Given the viewer in %s, When the part is rendered before hydration, Then the notice and the button carry the texts given, inside a region that is read out',
  (target) => {
    const markup = render(target)
    const region = markup.match(
      /<div\b(?=[^>]*\brole="status")(?=[^>]*\baria-live="polite")(?=[^>]*\bdata-viewer-translation="")[^>]*>\s*<div\b(?=[^>]*\bclass="viewer-notice")[^>]*>([\s\S]*?)<\/div>\s*<\/div>/,
    )
    expect(region?.[1]).toMatch(
      new RegExp(
        `<p\\b[^>]*>[\\s\\S]*<span\\b[^>]*>${copy[target].notice}</span></p>`,
      ),
    )
    expect(region?.[1]).toMatch(
      new RegExp(
        `<button\\b[^>]*class="button-secondary"[^>]*>${copy[target].original}</button>`,
      ),
    )
  },
)

test('F50-AC266: Given the part, When rendered, Then the line starts with a decorative translate icon', () => {
  expect(render('en')).toMatch(
    /<p\b[^>]*>\s*<svg\b(?=[^>]*\baria-hidden="true")[^>]*>[\s\S]*?<\/svg>\s*<span\b/,
  )
})

test('F50-AC39: Given a translation is expected, When the part is rendered before hydration, Then the line takes its place blank: hidden from sight and from readers, and not collapsed', () => {
  const markup = render('en')
  const notice = markup.match(/<div\b[^>]*class="viewer-notice"[^>]*>/)?.[0]
  expect(notice).toMatch(/\bdata-idle=""/)
  expect(notice).toMatch(/\baria-hidden="true"/)
  expect(
    markup.match(/<div\b[^>]*data-viewer-translation=""[^>]*>/)?.[0],
  ).not.toMatch(/\bhidden\b/)
})

test('F50-AC39: Given no translation is expected, When the part is rendered before hydration, Then the line is collapsed', () => {
  const markup = render('en', copy.en.notice, false)
  expect(
    markup.match(/<div\b[^>]*data-viewer-translation=""[^>]*>/)?.[0],
  ).toMatch(/\bhidden=""/)
})

test('F50-AC42: Given the part, When rendered before hydration, Then the button is shown and the text is the notice, not the one for waiting', () => {
  const markup = render('en')
  expect(markup.match(/<span\b[^>]*>([^<]*)<\/span>/)?.[1]).toBe(copy.en.notice)
  expect(markup.match(/<button\b[^>]*>/)?.[0]).not.toMatch(/\bhidden\b/)
})

test('Given the part, When rendered, Then the button is a plain button that submits nothing', () => {
  expect(render('en')).toMatch(/<button\b[^>]*\btype="button"/)
})

test('F50-AC24: Given a notice text that holds a tag, When rendered, Then the tag is escaped', () => {
  expect(render('en', '<b>x</b>')).toContain('&lt;b&gt;x&lt;/b&gt;')
})
