import { externalDocumentBody } from '../src/communities/external-document-page'
import { expect, test } from 'vitest'
import { ViewerStickyNotes } from '@/components/ViewerStickyNotes'
test.each([
  ['ja', 'このスライドの付箋', '保存'],
  ['en', 'Notes on these slides', 'Save'],
] as const)(
  'F48-AC14/AC24 Given the %s external slide, when notes have not arrived, then the localized list is hidden and has no rows',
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

test('external documents mount one undo toast for signed-in readers', () => {
  const view = {
    title: 'Slides',
    player: null,
    presenter: '',
    source: 'https://example.org/talk',
    meetings: [],
    posts: [],
    related: null,
  }
  for (const signedIn of [false, true]) {
    const html = String(
      externalDocumentBody(
        { ...view, sticky: { signedIn, slide: '/talk' } },
        'ja',
      ),
    )
    expect(html.match(/class="note-undo-toast"/g) ?? []).toHaveLength(
      Number(signedIn),
    )
  }
})
