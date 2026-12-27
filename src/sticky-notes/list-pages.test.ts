import { expect, test } from 'vitest'
import { availability } from './availability'
import { listBody } from './list-pages'
import type { ListNote, ListQuery } from './list'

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
    look: {
      kind: 'open',
      cover:
        listingId === null ? null : { kind: 'external-talk', id: listingId },
    },
  }
}

/** What stands under the picture of each note. */
const lines = (html: string) =>
  [...html.matchAll(/<p class="note-of">(.*?)<\/p>/g)].map(([, line]) =>
    line
      .replace(/<\/(strong|span)>/g, ' ')
      .replace(/<[^>]*>/g, '')
      .trim(),
  )

test.each([7, null])(
  'F48-AC93: Given an external talk listed as %s, When the list is drawn, Then the note is on its cover, or on its title without one, and only the title stands under it',
  (listingId) => {
    const html = String(
      listBody([external('élise', listingId)], query, 'en', now),
    )
    expect(html.match(/href="\/talk"/g)).toHaveLength(1)
    expect(html).toContain('aria-label="Open Talk"')
    expect(html.match(/<img[^>]*src="([^"]*)"/)?.[1]).toBe(
      listingId === null ? undefined : '/covers/small/480/external-talk/7',
    )
    expect(lines(html)).toEqual(['Talk'])
    expect(html).not.toContain('élise')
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

test.each([
  ['slide', ['Former title Bo']],
  ['color', ['Former title Bo']],
  ['newest', ['Former title Bo Dec 31, 2026']],
  ['oldest', ['Former title Bo Dec 31, 2026']],
] as const)(
  'F48-AC28 F48-AC29 F48-AC95: Given notes on slides that cannot be read, arranged by %s, When the list is drawn, Then each can only be removed, whose they were is told unless the service hid them, the query stays, and the day shows where it orders them',
  (arrange, expected) => {
    const gone: ListNote = {
      ...external('', null),
      slide: { kind: 'gone', title: 'Former title', author: 'Bo' },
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
    expect(html.match(/No longer available/g)).toHaveLength(2)
    expect(lines(html)).toEqual(expected)
  },
)

test('F48-AC93: Given notes on pages of a deck, When the list is drawn, Then each leads to its page, with the title and the page under it, and has a wider paper for a longer memo', () => {
  const note = (page: number | null, memo: string): ListNote => ({
    id: `on-${page}`,
    deckId: 'demo',
    page,
    note: memo,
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
    look: { kind: 'open', cover: { kind: 'deployment', id: 'v1' } },
  })
  const html = String(
    listBody(
      [note(null, ''), note(2, 'a'.repeat(32)), note(3, '🌱'.repeat(33))],
      query,
      'en',
      now,
    ),
  )
  expect(html).toContain('aria-label="Open this page of Demo"')
  expect(
    [...html.matchAll(/class="note-image" href="([^"]*)"/g)].map(
      ([, href]) => href,
    ),
  ).toEqual(['/@alice/demo', '/@alice/demo/2', '/@alice/demo/3'])
  expect(html.match(/src="\/covers\/small\/480\/v1\.webp"/g)).toHaveLength(3)
  expect(lines(html)).toEqual(['Demo', 'Demo Page 2', 'Demo Page 3'])
  expect(
    [...html.matchAll(/class="(note-paper[^"]*)"/g)].map(([, name]) => name),
  ).toEqual([
    'note-paper note-muted',
    'note-paper',
    'note-paper note-paper-wide',
  ])
  expect(html).not.toContain('@alice<')
})
