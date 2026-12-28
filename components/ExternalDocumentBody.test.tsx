import { externalDocumentBody } from '../src/communities/external-document-page'
import { expect, test } from 'vitest'

test('external documents mount one undo toast for signed-in readers, and a place for their notes', () => {
  const view = {
    title: 'Slides',
    player: null,
    author: { presenter: '' },
    source: 'https://example.org/talk',
    meetings: [],
    posts: [],
    related: null,
  }
  for (const notes of [null, []]) {
    const html = String(
      externalDocumentBody(
        {
          ...view,
          sticky: { slide: '/talk', reader: notes && 'mei', notes },
        },
        'ja',
      ),
    )
    expect(html.match(/class="note-undo-toast"/g) ?? []).toHaveLength(
      notes ? 1 : 0,
    )
    expect(html.includes('class="papers"')).toBe(notes !== null)
    expect(html).not.toContain('data-notes')
  }
})
