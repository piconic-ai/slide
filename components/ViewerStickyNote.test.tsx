import { expect, test } from 'vitest'
import { ViewerStickyNote } from '@/components/ViewerStickyNote'

test.each([
  ['ja', '付箋', ['赤', '橙', '黄', '緑', '青']],
  ['en', 'Sticky note', ['Red', 'Orange', 'Yellow', 'Green', 'Blue']],
] as const)(
  'F48-AC89/AC71/AC99/AC24: Given the %s viewer, when rendered, then the named action opens a memo with five named colors and yellow selected',
  (lang, label, colors) => {
    const markup = String(
      ViewerStickyNote({
        lang,
        title: 'Talk',
        slide: '/@alice/talk',
        endpoint: '/api/sticky-notes/alice/talk',
      }),
    )
    expect(markup).toMatch(
      new RegExp('<button[^>]+sticky-trigger(?:(?!</button).)*>' + label, 's'),
    )
    expect(markup).not.toMatch(/<button[^>]*data-has-note/)
    expect(markup).toContain('<dialog')
    expect(markup).toMatch(
      new RegExp(
        '<textarea[^>]+aria-label="' + (lang === 'ja' ? 'メモ' : 'Memo') + '"',
      ),
    )
    expect(markup).toContain('role="radiogroup"')
    expect(markup).toContain('role="status"')
    expect(markup).toContain('role="alert"')
    expect(markup).not.toContain('type="submit"')
    const radios = markup.match(/<input[^>]+type="radio"[^>]*>/g) ?? []
    expect(radios).toHaveLength(5)
    for (const [index, color] of colors.entries())
      expect(radios[index]).toContain('aria-label="' + color + '"')
    expect(radios.filter((radio) => radio.includes('checked'))).toEqual([
      expect.stringContaining('value="yellow"'),
    ])
  },
)
