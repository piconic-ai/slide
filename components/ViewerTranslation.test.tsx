import { expect, test } from 'vitest'
import { ViewerTranslation } from '@/components/ViewerTranslation'

const copy = {
  ja: {
    notice: '英語から自動翻訳',
    pending: '翻訳しています…',
    label: '自動翻訳',
  },
  en: {
    notice: 'Auto-translated from Japanese',
    pending: 'Translating…',
    label: 'Automatic translation',
  },
}

function render(
  target: 'ja' | 'en',
  label = copy[target].label,
  expected = true,
) {
  return String(
    ViewerTranslation({
      endpoint: '/translate',
      target,
      maxSentences: 10,
      maxSentenceChars: 100,
      maxTotalChars: 1000,
      notice: copy[target].notice,
      pending: copy[target].pending,
      label,
      expected,
    }),
  ).replace(/<!--[\s\S]*?-->/g, '')
}

test.each(['ja', 'en'] as const)(
  'F50-AC277: Given the viewer in %s, When the mark renders before hydration, Then the switch has a localized name and a separate polite status',
  (target) => {
    const markup = render(target)
    expect(markup).toMatch(
      /<div\b(?=[^>]*class="translation-mark")(?=[^>]*data-translation-mark="")[^>]*>\s*<button\b[^>]*>[\s\S]*?<\/button>\s*<span\b(?=[^>]*class="visually-hidden")(?=[^>]*role="status")(?=[^>]*aria-live="polite")[^>]*><\/span>\s*<\/div>/,
    )
    const button = markup.match(/<button\b[^>]*>/)?.[0]
    expect(button).toContain(`aria-label="${copy[target].label}"`)
    expect(button).toContain('aria-pressed="true"')
  },
)

test('F50-AC277: Given the mark, When rendered, Then the switch contains a decorative translate icon', () => {
  expect(render('en')).toMatch(
    /<button\b[^>]*>\s*<svg\b(?=[^>]*\baria-hidden="true")[^>]*>[\s\S]*?<\/svg>\s*<\/button>/,
  )
})

test('F50-AC279: Given an expected translation, When rendered before hydration, Then the idle mark keeps its place with the switch disabled', () => {
  const markup = render('en')
  const mark = markup.match(/<div\b[^>]*data-translation-mark=""[^>]*>/)?.[0]
  expect(mark).toContain('data-idle=""')
  expect(mark).not.toMatch(/\bhidden\b|data-waiting/)
  expect(markup.match(/<button\b[^>]*>/)?.[0]).toMatch(/\bdisabled\b/)
})

test('F50-AC279: Given no translation is expected, When the part is rendered before hydration, Then the switch is hidden, and the empty status is there for who hears the page', () => {
  const markup = render('en', copy.en.label, false)
  expect(markup.match(/<button\b[^>]*>/)?.[0]).toMatch(/\bhidden=""/)
  expect(
    markup.match(/<div\b[^>]*data-translation-mark=""[^>]*>/)?.[0],
  ).not.toMatch(/\bhidden\b/)
  expect(markup).toMatch(/<span\b(?=[^>]*role="status")[^>]*><\/span>/)
})

test('F50-AC42: Given the part, When rendered before hydration, Then the mark announces neither a translation nor a wait', () => {
  const markup = render('en')
  expect(markup.match(/<span\b[^>]*>([^<]*)<\/span>/)?.[1]).toBe('')
  expect(markup.match(/<button\b[^>]*>/)?.[0]).not.toMatch(/\bhidden\b/)
})

test('Given the part, When rendered, Then the button is a plain button that submits nothing', () => {
  expect(render('en')).toMatch(/<button\b[^>]*\btype="button"/)
})

test('F50-AC24: Given a mark label that holds a tag, When rendered, Then the tag is escaped', () => {
  expect(render('en', '<b>x</b>')).toContain('&lt;b&gt;x&lt;/b&gt;')
})
