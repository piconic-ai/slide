import { expect, test } from 'vitest'
import { CompactDeckCard } from './CompactDeckCard'

// Rendered straight from the source, so the lines of the component are
// measured: the integration test reads the built template under dist/.
// This test checks the card's own decisions, not the BarefootJS marks.
type Deck = Parameters<typeof CompactDeckCard>[0]['deck']
const base: Deck = {
  name: 'Talk',
  href: '/talk',
  coverUrl: '/cover',
  deploymentId: 'v1',
  avatarUrl: '/face',
  authorHref: '/@alice',
  handle: 'alice',
}
const render = (changes: Partial<Deck>, action = false) =>
  String(
    <CompactDeckCard deck={{ ...base, ...changes }}>
      {action ? <a href="/remove">Remove</a> : undefined}
    </CompactDeckCard>,
  )
const plainCover =
  '<a class="card-cover compact-slide" href="/talk" aria-label="Talk"><span class="deck-cover"><span class="deck-cover-name" aria-hidden="true">Talk</span></span></a>'

test('F44-AC27: Given a published cover, When rendered, Then the cover carries the preview image and the author line follows', () => {
  const html = render({})
  expect(html).toContain(
    '<li class="deck-card"><a class="card-cover compact-slide" href="/talk"',
  )
  expect(html).toContain('data-preview-image="true"')
  // F03-AC292: the name is held while the cover is on its way.
  expect(html).toContain('<span class="deck-cover" data-hold-name="">')
  expect(html).toContain('<img data-cover="true" src="/cover"')
  expect(html).toContain('<a class="card-author" href="/@alice">')
  expect(html).toContain('>A<img data-cover="" src="/face"')
  expect(html).toContain('@alice</a></p></li>')
})

test.each([
  ['no cover image', { coverUrl: null }],
  ['no deployment', { deploymentId: null }],
])(
  'F46-AC45: Given %s, When rendered, Then the plain cover link replaces the preview',
  (_, changes) => {
    const html = render(changes)
    expect(html).toContain(
      `<li class="deck-card">${plainCover}<p class="card-meta">`,
    )
    expect(html).not.toContain('data-preview-image')
  },
)

test('F30-AC67: Given an action and a lower-case handle, When rendered, Then the action follows the author and the initial is upper-case', () => {
  const html = render({ handle: 'x' }, true)
  expect(html).toContain('>X<img data-cover=""')
  expect(html).toContain('@x</a><a href="/remove">Remove</a></p></li>')
})

test('F47-AC20: Given an empty handle and a name needing escapes, When rendered, Then no initial is drawn and the name stays escaped', () => {
  const html = render({ handle: '', name: 'A & <"B">' })
  expect(html).toContain('aria-hidden="true"><img data-cover=""')
  expect(html).toContain('aria-label="A &amp; &lt;&quot;B&quot;&gt;"')
})
