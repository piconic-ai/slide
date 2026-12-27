import { createRoot } from '@barefootjs/client'
import { expect, test } from 'vitest'
import { StickyListNote } from './StickyListNote'

test.each([
  { lang: 'ja' as const, note: '', label: 'メモを編集: メモなし' },
  { lang: 'en' as const, note: 'idea', label: 'Edit memo: idea' },
])(
  'F48-AC77 F48-AC78 F48-AC95: Given a $lang list row, when rendered, then one actions button and the localized items accompany its memo',
  ({ lang, note, label }) => {
    const html = createRoot((dispose) => {
      try {
        return String(
          StickyListNote({
            title: 'Talk',
            page: 2,
            url: '/@alice/talk/2',
            path: '/@alice/talk/2',
            lang,
            note,
            color: 'green',
            id: 'sample',
          }),
        )
      } finally {
        dispose()
      }
    })
    expect(html).toContain('type="button"')
    expect(html).toContain('aria-label="' + label + '"')
    expect(html).toContain('name="list-color-sample"')
    expect(html).toContain(lang === 'ja' ? 'テキストを編集' : 'Edit text')
    expect(html).toMatch(
      new RegExp(
        `role="menuitem" href="/@alice/talk/2"[^>]*>(?:<!--[^>]*-->)*${lang === 'ja' ? 'ページを開く' : 'Open the page'}`,
      ),
    )
    expect(html.match(/class="note-actions-trigger"/g)).toHaveLength(1)
  },
)
