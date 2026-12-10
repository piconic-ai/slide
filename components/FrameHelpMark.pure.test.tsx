import { expect, test } from 'vitest'
import { LANGS } from '../src/site/i18n'
import { frameMarkTarget } from '../src/help/frame-places'
import { FrameHelpMark } from './FrameHelpMark'

test.each([
  ['deck-slide', '/help/slides'],
  ['deck-article', '/help/articles'],
  ['deck-links', '/help/articles/related-links'],
] as const)(
  'F36-AC50: Given the block %s, When its mark is drawn, Then it is one link to %s that a screen reader names',
  (mark, href) => {
    for (const lang of LANGS) {
      const html = String(<FrameHelpMark mark={mark} lang={lang} />)
      expect(html.match(/<a[\s>]/g)).toHaveLength(1)
      expect(html).toContain(`href="${href}"`)
      expect(html).toContain('class="help-mark"')
      expect(html).toContain(
        `aria-label="${frameMarkTarget(mark, lang).label}"`,
      )
    }
  },
)

test.each([
  [
    'deck-slide',
    'ja',
    '<a class="help-mark" href="/help/slides" aria-label="スライドについてのヘルプ" title="スライドについてのヘルプ"><span aria-hidden="true">?</span></a>',
  ],
  [
    'deck-links',
    'ja',
    '<a class="help-mark" href="/help/articles/related-links" aria-label="関連リンクについてのヘルプ" title="関連リンクについてのヘルプ"><span aria-hidden="true">?</span></a>',
  ],
  [
    'deck-slide',
    'en',
    '<a class="help-mark" href="/help/slides" aria-label="Help on slides" title="Help on slides"><span aria-hidden="true">?</span></a>',
  ],
  [
    'deck-links',
    'en',
    '<a class="help-mark" href="/help/articles/related-links" aria-label="Help on related links" title="Help on related links"><span aria-hidden="true">?</span></a>',
  ],
] as const)(
  'F36-AC50: Given mark %s in %s, When rendered, Then the HTML preserves the link markup',
  (mark, lang, expected) => {
    expect(String(<FrameHelpMark mark={mark} lang={lang} />)).toBe(expected)
  },
)
