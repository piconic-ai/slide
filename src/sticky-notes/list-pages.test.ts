import { DomUtils, parseDocument } from 'htmlparser2'
import { expect, test } from 'vitest'
import { withoutBfMarks } from '../site/test-bf-marks'
import type { ListedSlide } from '../site/listed-slide'
import { listBody } from './list-pages'
import type { ListNote, ListQuery } from './list'

const query: ListQuery = { arrange: 'slide', words: '', color: null }
const now = Date.UTC(2026, 11, 31, 15)
const SHORT = 'x'.repeat(40)

const listed = (title: string, rest: Partial<ListedSlide> = {}) => ({
  title,
  href: '/' + title.toLowerCase(),
  cover: { kind: 'deployment', id: title } as const,
  colours: 'mikan' as const,
  under: { name: 'Hanako', href: null },
  ownCover: false,
  previewPages: [],
  ...rest,
})
/** A note on a slide of another site, seconds before now. */
const external = (
  title: string,
  ago: number,
  slide: Partial<ListedSlide> = {},
): ListNote => ({
  externalUrl: 'https://slides.example/' + title,
  id: title + '/' + ago,
  page: null,
  note: 'memo ' + ago,
  color: 'red',
  marked: false,
  createdAt: now / 1000 - ago,
  slide: {
    kind: 'readable',
    title,
    author: 'Hanako',
    path: '/' + title.toLowerCase(),
  },
  look: { kind: 'open', slide: listed(title, slide), deckId: null },
})

const wordsOf = (node: Parameters<typeof DomUtils.textContent>[0]) =>
  DomUtils.textContent(node).replace(/\s+/g, ' ').trim()
/** The groups of a list: what stands before the notes, and the memos after it. */
const groupsOf = (html: string) =>
  DomUtils.findAll(
    ({ attribs }) => attribs.class === 'note-group',
    parseDocument(withoutBfMarks(html)).children,
  ).map((group) => {
    const head = DomUtils.findOne(
      ({ attribs }) => (attribs.class ?? '').split(' ').includes('note-head'),
      group.children,
    )!
    const cover = DomUtils.getElementsByTagName('a', head)[0]
    const heading = DomUtils.getElementsByTagName('h2', head)[0]!
    return {
      cover: cover && {
        name: cover.attribs['aria-label'],
        href: cover.attribs.href,
        image: DomUtils.getElementsByTagName('img', cover)[0]?.attribs.src,
      },
      heading: cover
        ? null
        : wordsOf(
            DomUtils.findOne(
              ({ attribs }) => attribs.class === 'visually-hidden',
              heading.children,
            ) ?? heading,
          ),
      under: DomUtils.findAll(
        ({ name, attribs }) =>
          name === 'span' &&
          ['note-by', 'note-status'].includes(attribs.class ?? ''),
        head.children,
      ).map(wordsOf),
      memos: DomUtils.findAll(
        ({ attribs }) =>
          (attribs.class ?? '').split(' ').includes('note-memo') &&
          attribs.class !== undefined,
        group.children,
      ).map(wordsOf),
    }
  })

test('F48-AC93: Given two slides with several notes, When the list opens, Then the cover of each stands once before its notes, with who spoke, and nothing counts or numbers them', () => {
  const html = String(
    listBody(
      [
        external('Old', 30),
        external('New', 20, { cover: null, under: null }),
        external('New', 10, { cover: null, under: null }),
        external('Old', 40),
      ],
      query,
      'en',
      now,
    ),
  )
  expect(groupsOf(html)).toEqual([
    {
      cover: { name: 'New', href: '/new', image: undefined },
      heading: null,
      under: [],
      memos: ['memo 20', 'memo 10'],
    },
    {
      cover: {
        name: 'Old',
        href: '/old',
        image: '/covers/small/480/Old.webp',
      },
      heading: null,
      under: ['Hanako'],
      memos: ['memo 40', 'memo 30'],
    },
  ])
  expect(html).not.toMatch(/<time|Page \d|\d notes/)
})

test.each([
  [
    'newest',
    ['Dec 31, 2026', 'Dec 30, 2026'],
    [['memo 10', 'memo 20'], ['memo 90000']],
  ],
  [
    'oldest',
    ['Dec 30, 2026', 'Dec 31, 2026'],
    [['memo 90000'], ['memo 20', 'memo 10']],
  ],
  ['color', ['Red', 'Green'], [['memo 20', 'memo 90000'], ['memo 10']]],
] as const)(
  'F48-AC97: Given notes of two days and colors, When the list is arranged by %s, Then the day or the color stands before its notes, and no slide does',
  (arrange, headings, memos) => {
    const rows = [
      external('A', 90000),
      external('B', 20),
      { ...external('A', 10), color: 'green' as const },
    ]
    const groups = groupsOf(
      String(listBody(rows, { ...query, arrange }, 'en', now)),
    )
    expect(groups.map(({ heading }) => heading)).toEqual(headings)
    expect(groups.map((group) => group.memos)).toEqual(memos)
    expect(groups.every(({ cover }) => cover === undefined)).toBe(true)
  },
)

test.each([
  [SHORT, false],
  [SHORT + 'x', true],
  ['🌱'.repeat(40), false],
])(
  'F48-AC94: Given the memo %s, When the list is drawn, Then only one of more than forty characters takes the room of two',
  (note, long) => {
    const html = String(
      listBody([{ ...external('A', 1), note }], query, 'en', now),
    )
    expect(/class="note-entry"[^>]* data-long/.test(html)).toBe(long)
  },
)

test('An empty list offers browsing, while empty search or color results offer to clear filters', () => {
  const rows = [external('A', 1)]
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
  'F48-AC28 F48-AC29: Given notes on slides nobody can read, When the list is arranged by %s, Then each can only be removed, the query stays, and it is told why',
  (arrange) => {
    const gone: ListNote = {
      ...external('Gone', 1),
      slide: { kind: 'gone', title: 'Former title', author: 'Bo' },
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
        { arrange, words: 'memo', color: 'red' },
        'en',
        now,
      ),
    )
    const keep = arrange === 'slide' ? '' : 'arrange=' + arrange + '&amp;'
    for (const id of ['Gone%2F1', 'other'])
      expect(html).toContain(
        '/' + id + '/remove?' + keep + 'q=memo&amp;color=red',
      )
    expect(html).toContain('Notes containing “memo”')
    expect(html).not.toMatch(/<button[^>]*class="note-memo/)
    const groups = groupsOf(html)
    if (arrange === 'slide')
      expect(groups.map(({ heading, under }) => [heading, ...under])).toEqual([
        ['Former title', 'Bo', 'No longer available'],
        ['No longer available'],
      ])
    else expect(html.match(/>No longer available</g)).toHaveLength(2)
  },
)

test('F48-AC95: Given a note on a page of a slide here, When the list is drawn, Then its menu leads to that page, and its cover to the slide', () => {
  const row: ListNote = {
    id: 'local',
    deckId: 'demo',
    page: 2,
    note: '',
    color: 'red',
    marked: false,
    createdAt: now / 1000,
    slide: {
      kind: 'readable',
      handle: 'alice' as never,
      slug: 'demo' as never,
      title: 'Demo',
      author: 'alice' as never,
    },
    look: {
      kind: 'open',
      slide: listed('Demo', { href: '/@alice/demo' }),
      deckId: 'demo',
    },
  }
  const html = String(listBody([row], query, 'en', now))
  expect(groupsOf(html)[0]?.cover?.href).toBe('/@alice/demo')
  expect(withoutBfMarks(html)).toMatch(
    /<a role="menuitem" href="\/@alice\/demo\/2"[^>]*>\s*Open the page/,
  )
  expect(html).toContain('>No memo<')
})
