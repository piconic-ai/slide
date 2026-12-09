import { expect, test } from 'vitest'
import { ViewerPageNav } from '@/components/ViewerPageNav'
import { pageNavText } from '../src/share/page-nav-text'

test.each(['ja', 'en'] as const)(
  'Given the %s viewer, when rendered before hydration, then it has named turn buttons, a hidden slider and an empty page label',
  (lang) => {
    const copy = pageNavText[lang]
    const markup = String(ViewerPageNav({ ...copy, lang }))
    const buttons = markup.match(/<button\b[^>]*>/g)
    expect(buttons).toEqual([
      expect.stringContaining('aria-label="' + copy.previousLabel + '"'),
      expect.stringContaining('aria-label="' + copy.nextLabel + '"'),
    ])
    // F03-AC215: the slider is there for hydration but stays hidden until a total is known.
    expect(markup).toMatch(
      /<div class="viewer-seek" role="slider"[^>]*\bhidden=""/,
    )
    expect(markup).toContain('aria-label="' + copy.seekLabel + '"')
    expect(markup.replace(/<!--[\s\S]*?-->/g, '')).toMatch(
      /<span class="viewer-page-label"[^>]*><\/span>/,
    )
  },
)
