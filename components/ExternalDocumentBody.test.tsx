import { externalDocumentBody } from '../src/communities/external-document-page'
import { expect, test } from 'vitest'

test('external documents mount one undo toast for signed-in readers', () => {
  const view = {
    title: 'Slides',
    player: null,
    author: { presenter: '' },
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
