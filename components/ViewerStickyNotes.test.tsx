import { expect, test } from 'vitest'
import { ViewerStickyNotes } from '@/components/ViewerStickyNotes'
test.each([
  ['ja', 'このスライドの付箋', '保存'],
  ['en', 'Notes on these slides', 'Save'],
] as const)(
  'F48-AC61/AC24 Given the %s external slide, when notes have not arrived, then the localized list is hidden and has no rows',
  (lang, title, save) => {
    const html = String(
      ViewerStickyNotes({
        lang,
        slide: '/view/example.org/talk',
        endpoint: '/api/sticky-notes/external?key=example.org%2Ftalk',
      }),
    )
    expect(html).toMatch(/<div[^>]*class="viewer-sticky-notes"[^>]*hidden/)
    expect(html).toContain(title)
    expect(html).toContain(save)
    expect(html).not.toMatch(/<li\b|data-color=/)
    expect(html.match(/type="radio"/g)).toHaveLength(5)
  },
)
