import { expect, test } from 'vitest'
import { availability } from './availability'
import { listBody } from './list-pages'
import { noteLook, type ListNote, type ListQuery } from './list'

const query: ListQuery = { arrange: 'slide', words: '', color: null }
const now = Date.UTC(2026, 11, 31, 15)
function external(author: string, listingId: number | null): ListNote {
  return {
    externalUrl: 'https://slides.example/talk',
    id: 'note/1',
    page: null,
    note: 'idea',
    color: 'red',
    createdAt: now / 1000,
    slide: { kind: 'readable', title: 'Talk', author, path: '/talk' },
    look: noteLook({ kind: 'external', listingId }),
  }
}

test.each([
  { listingId: 7, author: 'élise' },
  { listingId: null, author: '' },
])(
  'An external talk with listing $listingId uses its available cover and presenter',
  ({ listingId, author }) => {
    const html = String(
      listBody([external(author, listingId)], query, 'en', now),
    )
    expect(html.match(/href="\/talk"/g)).toHaveLength(2)
    expect(html).toContain('aria-label="Open Talk"')
    expect(html).toContain('>Jan 1</time>')
    if (listingId) {
      expect(html.match(/src="\/covers\/external-talk\/7"/g)).toHaveLength(2)
      expect(html).toContain('>É</span>élise</span>')
    } else {
      expect(html).not.toContain('<img')
      expect(html).not.toContain('class="card-author"')
    }
  },
)

test('An empty list offers browsing, while empty search or color results offer to clear filters', () => {
  const rows = [external('', null)]
  expect(String(listBody([], query, 'en', now))).toContain('Browse slides')
  for (const [words, message] of [
    ['absent', 'No notes contain “absent”.'],
    ['', 'You have no notes of this color.'],
  ]) {
    const html = String(
      listBody(rows, { arrange: 'oldest', color: 'green', words }, 'en', now),
    )
    expect(html).toContain(message)
    expect(html).toContain(
      'href="/my/sticky-notes?arrange=oldest">Clear filters',
    )
    expect(html).not.toContain('Browse slides')
  }
})

test.each(['slide', 'color', 'oldest', 'newest'] as const)(
  'Unavailable notes in %s preserve the remove query and show the appropriate heading',
  (arrange) => {
    const gone: ListNote = {
      ...external('', null),
      slide: { kind: 'gone', title: 'Former title', author: '' },
      createdAt: now / 1000 - 1,
      look: { kind: 'closed' },
    }
    const hidden: ListNote = {
      ...gone,
      externalUrl: 'https://slides.example/hidden',
      id: 'other',
      slide: { kind: 'hidden' },
    }
    const html = String(
      listBody(
        [gone, hidden],
        { arrange, words: 'idea', color: 'red' },
        'en',
        now,
      ),
    )
    const keep = arrange === 'slide' ? '' : 'arrange=' + arrange + '&amp;'
    expect(html).toContain('/note%2F1/remove?' + keep + 'q=idea&amp;color=red')
    expect(html).toContain('Notes containing “idea”')
    expect(html).not.toContain('class="note-image"')
    if (arrange === 'slide') {
      expect(html).toContain('<h2>Former title</h2>')
      expect(html).toContain('<h2>No longer available</h2>')
      expect(html.match(/<time\b/g)).toHaveLength(1)
    } else if (arrange === 'color') {
      expect(html).toMatch(/<h2>.*community-mark-red.*Red<\/h2>/)
      expect(html.match(/<time\b/g)).toHaveLength(1)
    } else {
      expect(html).not.toContain('<time')
      expect(html).toContain('<h2>Dec 31, 2026</h2>')
    }
  },
)

test('A readable deck page names its position in the link and shows its author handle and picture', () => {
  const row: ListNote = {
    id: 'local',
    deckId: 'demo',
    page: 2,
    note: '',
    color: 'red',
    createdAt: now / 1000,
    slide: availability(
      { title: '', slug: 'demo', authorHandle: 'alice' },
      {
        hiddenAt: null,
        deletedAt: null,
        suspendedUser: null,
        deploymentId: 'v1',
        handle: 'alice',
        slug: 'demo',
        title: 'Demo',
      },
    ),
    look: noteLook({
      kind: 'deck',
      contentBase: null,
      deploymentId: 'v1',
      coverPath: null,
      page: 2,
      avatarUrl: '/face',
    }),
  }
  const html = String(listBody([row], query, 'en', now))
  expect(html).toContain('aria-label="Open this page of Demo"')
  expect(html).toContain('href="/@alice/demo/2"')
  expect(html).toContain('src="/face"')
  expect(html).toContain('@alice</span>')
})
