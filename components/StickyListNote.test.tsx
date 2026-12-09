import { createRoot } from '@barefootjs/client'
import { expect, test } from 'vitest'
import { StickyListNote } from './StickyListNote'

test.each([
  { lang: 'ja' as const, note: '', label: 'メモを編集: メモなし' },
  { lang: 'en' as const, note: 'idea', label: 'Edit memo: idea' },
])(
  'Given a $lang list row, its memo button identifies the draft',
  ({ lang, note, label }) => {
    const html = createRoot((dispose) => {
      try {
        return String(
          StickyListNote({
            title: 'Talk',
            page: 2,
            url: '/@alice/talk/2',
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
    expect(html).toContain('<div hidden')
  },
)
