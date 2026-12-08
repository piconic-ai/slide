import { createRoot } from '@barefootjs/client'
import { expect, test } from 'vitest'
import { StickyListControls } from './StickyListControls'

test.each(['', '計測'])(
  'F48-AC53/56/57: Given words "%s", the initial search state and sort choice reflect the URL',
  (words) => {
    const html = createRoot((dispose) => {
      try {
        return String(
          StickyListControls({
            lang: 'ja',
            query: { arrange: 'color', words, color: 'red' },
            action: '/my/sticky-notes',
            closeHref: '/my/sticky-notes?arrange=color&color=red',
            choices: [
              { label: '色ごと', checked: true, href: '?arrange=color' },
            ],
          }),
        )
      } finally {
        dispose()
      }
    })
    expect(html.match(/<form[^>]*>/)?.[0].includes('hidden')).toBe(!words)
    expect(html).toContain('aria-label="並び: 色ごと"')
    expect(html.match(/<h1\b/g)).toHaveLength(1)
    expect(html.match(/<h1[^>]*>/)?.[0].includes('visually-hidden')).toBe(
      Boolean(words),
    )
    expect(
      html.match(/<button[^>]+aria-label="メモ・題名・作者で探す"[^>]*>/)?.[0],
    ).toContain('aria-expanded="' + Boolean(words) + '"')
    expect(html).toContain('aria-checked="true"')
    expect(html).toContain('aria-expanded="false"')
    expect(html).toContain('name="color" value="red"')
    expect(html).toContain('name="arrange" value="color"')
  },
)
