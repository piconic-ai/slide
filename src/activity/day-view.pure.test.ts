import { expect, test } from 'vitest'
import { daysOf, type Deeds, gatheringsByDay } from './activity'
import { dayView, dayViewSchema } from './day-view'
import { parseActivityQuery } from './query'
import {
  at,
  followed,
  goneSlide,
  hiddenSlide,
  noteOn,
  pathOf,
  published,
} from './test-deeds'

const now = at('2026-12-28 09:00') * 1000
const view = (
  deeds: Partial<Deeds>,
  given: Partial<Parameters<typeof dayView>[1]> = {},
) => {
  const all = { notes: [], slides: [], follows: [], ...deeds }
  const [day] = daysOf(all, parseActivityQuery({}))
  const shown = dayView(day!, {
    place: null,
    presentedAt: new Map(),
    memos: false,
    lang: 'ja',
    now,
    ...given,
  })
  // What the browser gets as JSON is all of it.
  expect(dayViewSchema.parse(JSON.parse(JSON.stringify(shown)))).toEqual(shown)
  return shown
}

test.each([
  [[3, 12, 2], 2],
  [[null, 12], 12],
  [[null], undefined],
])(
  'F54-AC5, F53-AC16: Given notes on the pages %j of a slide, When the day is shown, Then its cover leads to page %s and says how many there are, who spoke and where',
  (pages, first) => {
    const { slides } = view(
      {
        notes: pages.map((page, n) =>
          noteOn('talk', `2026-12-27 10:0${n}`, { page }),
        ),
      },
      {
        presentedAt: new Map([
          [
            'talk',
            { url: 'https://event.example/', name: 'Meetup #1', isFirst: true },
          ],
        ]),
      },
    )
    expect(slides).toEqual([
      {
        key: 'noted:talk 2026-12-27 10:00',
        colours: 'mikan',
        slide: {
          kind: 'open',
          // It opens with the notes in sight, in any tab of the browser.
          href: pathOf('talk', first) + '#notes',
          title: 'Title of talk',
          speaker: '@speaker',
          event: 'Meetup #1',
          cover: { kind: 'deployment', id: 'version-of-talk' },
          ownCover: false,
          previewPages: expect.any(Array),
        },
        under: {
          kind: 'count',
          notes: pages.map((_, n) => `talk 2026-12-27 10:0${n}`),
        },
      },
    ])
  },
)

test('F53-AC16, F54-AC4: Given notes on slides whose event has no name, on some that were presented nowhere, and on some that a community listed from another site, When the day is shown, Then each cover says as much of the event as is known, and no such event names the day', () => {
  const listed = noteOn('listed', '2026-12-27 12:00')
  const notes = [
    noteOn('nameless', '2026-12-27 10:00'),
    noteOn('nowhere', '2026-12-27 11:00'),
    { ...listed, look: { ...listed.look, deckId: null } },
  ] as Deeds['notes']
  const presentedAt = new Map([
    ['nameless', { url: 'https://event.example/', name: '', isFirst: true }],
  ])
  const { slides } = view({ notes }, { presentedAt })
  expect(
    slides.map(
      ({ slide }) => slide.kind === 'open' && [slide.title, slide.event],
    ),
  ).toEqual(
    expect.arrayContaining([
      ['Title of nameless', ''],
      ['Title of nowhere', null],
      ['Title of listed', ''],
    ]),
  )
  expect(gatheringsByDay(notes, presentedAt).size).toBe(0)
})

test('F54-AC21: Given notes with and without a memo, When they are to be read, Then each is there as it was stuck, with its marker', () => {
  const { slides } = view(
    {
      notes: [
        noteOn('talk', '2026-12-27 10:00', { id: '1', note: '', marked: true }),
        noteOn('talk', '2026-12-27 10:01', { id: '2', note: 'Two\nlines' }),
      ],
    },
    { memos: true },
  )
  expect(slides[0]?.under).toEqual({
    kind: 'memos',
    memos: [
      { id: '1', text: '', marked: true },
      { id: '2', text: 'Two\nlines', marked: false },
    ],
  })
})

test('F54-AC14: Given notes on slides that nobody can read, When the day is shown, Then those that are gone say what they were called, and those that the operator hid nothing', () => {
  const { slides } = view(
    {
      notes: [
        noteOn('gone', '2026-12-27 10:00', { note: 'one', ...goneSlide }),
        noteOn('hidden', '2026-12-27 11:00', { note: 'two', ...hiddenSlide }),
      ],
    },
    { memos: true },
  )
  expect(slides.map(({ slide }) => slide)).toEqual([
    { kind: 'gone', title: 'Old title', author: '@gone-author' },
    { kind: 'hidden' },
  ])
  const { deckId: _, ...hidden } = noteOn('x', '2026-12-27 12:00', {
    id: 'three',
    ...hiddenSlide,
  }) as ReturnType<typeof noteOn> & { deckId: string }
  const outside = { ...hidden, externalUrl: 'https://slides.example/secret' }
  const said = JSON.stringify([slides, view({ notes: [outside] })])
  expect(said).not.toMatch(/Title of|speaker|secret/)
  expect(said).toContain('two')
})

test('F54-AC7, F54-AC19: Given a slide with an article and a follow, When their day is shown, Then the slide stands for each of the two, and the follow has a face to press', () => {
  const { slides, follows } = view({
    slides: [published('mine', '2026-12-27 10:00', '2026-12-27 11:00')],
    follows: [
      followed('friend', '2026-12-27 12:00', { name: 'Friend', picture: '/f' }),
      followed('club', '2026-12-27 13:00', { kind: 'community' }),
    ],
  })
  expect(slides.map(({ key, under }) => [key, under.kind])).toEqual([
    ['published:mine', 'published'],
    ['wrote:mine', 'wrote'],
  ])
  expect(slides[0]?.slide).toMatchObject({ kind: 'open', href: '/@me/mine' })
  expect(follows).toEqual([
    { kind: 'person', name: 'Friend', href: '/@friend', picture: '/f' },
    { kind: 'community', name: 'club', href: '/@club', picture: null },
  ])
})

test.each([
  ['ja', '2026-12-27 10:00', { before: '', day: '12月27日', after: '' }],
  ['en', '2026-12-27 10:00', { before: '', day: 'Dec 27', after: '' }],
  ['ja', '2025-01-02 10:00', { before: '2025年', day: '1月2日', after: '' }],
  ['en', '2025-01-02 10:00', { before: '', day: 'Jan 2', after: ', 2025' }],
] as const)(
  'F54-AC3, F54-AC17: Given a page in %s, When %s is shown, Then its date is %j',
  (lang, time, date) =>
    expect(view({ notes: [noteOn('a', time)] }, { lang }).date).toEqual(date),
)

test('F54-AC4: Given a day with a gathering, When it is shown, Then its name leads to the page of the gathering', () => {
  const { place } = view(
    { notes: [noteOn('a', '2026-12-27 10:00')] },
    { place: { url: 'https://connpass.com/event/1/', name: 'Night #1' } },
  )
  expect(place).toEqual({
    name: 'Night #1',
    href: expect.stringMatching(/^\/link\/connpass\.com\/event\/1/),
  })
})
