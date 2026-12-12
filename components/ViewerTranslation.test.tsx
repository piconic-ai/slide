import { expect, test } from 'vitest'
import { ViewerTranslation } from '@/components/ViewerTranslation'

const copy = {
  ja: { notice: '自動翻訳です', original: '元の言語' },
  en: { notice: 'Automatically translated', original: 'Original language' },
}

function render(target: 'ja' | 'en', notice = copy[target].notice) {
  return String(
    ViewerTranslation({
      endpoint: '/translate',
      target,
      maxSentences: 10,
      maxSentenceChars: 100,
      maxTotalChars: 1000,
      notice,
      original: copy[target].original,
    }),
  ).replace(/<!--[\s\S]*?-->/g, '')
}

test.each(['ja', 'en'] as const)(
  'F50-AC9: Given the viewer in %s, When the part is rendered before hydration, Then the notice and the button carry the texts given, inside a region that is read out, and the notice is hidden',
  (target) => {
    const markup = render(target)
    const region = markup.match(
      /<div\b(?=[^>]*\brole="status")(?=[^>]*\baria-live="polite")(?=[^>]*\bdata-viewer-translation="")[^>]*>\s*<div\b(?=[^>]*\bclass="viewer-notice")(?=[^>]*\bhidden="")[^>]*>([\s\S]*?)<\/div>\s*<\/div>/,
    )
    expect(region?.[1]).toMatch(
      new RegExp(`<p\\b[^>]*>${copy[target].notice}</p>`),
    )
    expect(region?.[1]).toMatch(
      new RegExp(
        `<button\\b[^>]*class="button-secondary"[^>]*>${copy[target].original}</button>`,
      ),
    )
  },
)

test('Given the part, When rendered, Then the button is a plain button that submits nothing', () => {
  expect(render('en')).toMatch(/<button\b[^>]*\btype="button"/)
})

test('F50-AC24: Given a notice text that holds a tag, When rendered, Then the tag is escaped', () => {
  expect(render('en', '<b>x</b>')).toContain('&lt;b&gt;x&lt;/b&gt;')
})
