import { expect, test } from 'vitest'
import {
  daysOf,
  gatheringsByDay,
  takeDays,
  type Day,
  type Deeds,
} from './activity'
import { parseActivityQuery } from './query'
import {
  followed,
  goneSlide,
  hiddenSlide,
  noteOn,
  published,
} from './test-deeds'

const none: Deeds = { notes: [], slides: [], follows: [] }
const ask = (
  deeds: Partial<Deeds>,
  raw: Parameters<typeof parseActivityQuery>[0] = {},
) => daysOf({ ...none, ...deeds }, parseActivityQuery(raw))

/** The days in few words: what was done on each, in its turn. */
const told = (days: readonly Day[]) =>
  days.map(({ key, slides, follows }) => [
    key,
    ...slides.map((slide) =>
      slide.did === 'noted'
        ? slide.notes.map(({ note }) => note)
        : `${slide.did} ${slide.of.deckId}`,
    ),
    ...follows.map(({ handle }) => `@${handle}`),
  ])

test('F54-AC3, F54-AC5, F54-AC7: Given notes, publications and follows, When the days are made, Then the newest day is first, a day has each noted slide once, and what was done stands in its turn', () => {
  const days = ask({
    notes: [
      noteOn('b', '2026-12-27 19:40', { note: 'b1' }),
      noteOn('a', '2026-12-27 19:50', { note: 'a2' }),
      noteOn('a', '2026-12-27 19:30', { note: 'a1' }),
      noteOn('a', '2026-12-20 08:00', { note: 'a0' }),
    ],
    slides: [published('mine', '2026-12-27 19:35', '2026-12-21 09:00')],
    follows: [
      followed('late', '2026-12-27 22:00'),
      followed('early', '2026-12-27 21:00'),
    ],
  })
  expect(told(days)).toEqual([
    ['2026-12-27', ['a1', 'a2'], 'published mine', ['b1'], '@early', '@late'],
    ['2026-12-21', 'wrote mine'],
    ['2026-12-20', ['a0']],
  ])
})

test('F54-AC3: Given notes on both sides of midnight in Japan, When the days are made, Then the one before it belongs to the day before', () => {
  const days = ask({
    notes: [
      noteOn('a', '2026-12-27 23:59', { note: 'last' }),
      noteOn('a', '2026-12-28 00:00', { note: 'first' }),
    ],
  })
  expect(told(days)).toEqual([
    ['2026-12-28', ['first']],
    ['2026-12-27', ['last']],
  ])
})

test('F54-AC5: Given notes stuck in one second, When the days are made twice, Then they stand in one order', () => {
  const notes = ['2', '1', '3'].map((id) =>
    noteOn('a', '2026-12-27 10:00', { id, note: id }),
  )
  expect(told(ask({ notes }))).toEqual([['2026-12-27', ['1', '2', '3']]])
  expect(told(ask({ notes: notes.toReversed() }))).toEqual(told(ask({ notes })))
})

const all: Deeds = {
  notes: [
    noteOn('a', '2026-12-27 10:00', { note: 'plain' }),
    noteOn('a', '2026-12-27 10:01', { note: 'good', marked: true }),
  ],
  slides: [
    published('mine', '2026-12-26 10:00', '2026-12-25 10:00'),
    published('unwritten', '2026-12-26 11:00'),
  ],
  follows: [followed('friend', '2026-12-24 10:00')],
}
test.each([
  ['notes', [['2026-12-27', ['plain', 'good']]]],
  ['slides', [['2026-12-26', 'published mine', 'published unwritten']]],
  ['articles', [['2026-12-25', 'wrote mine']]],
  ['follows', [['2026-12-24', '@friend']]],
])(
  'F54-AC20, F54-AC19: Given deeds of every kind, When only %s are asked for, Then only those are left, and an article without a day is not there',
  (kind, days) => expect(told(ask(all, { kind }))).toEqual(days),
)

test.each([
  ['PLAIN', [['2026-12-27', ['plain']]]],
  ['title of a', [['2026-12-27', ['plain', 'good']]]],
  ['@speaker', [['2026-12-27', ['plain', 'good']]]],
  [
    'title of mine',
    [
      ['2026-12-26', 'published mine'],
      ['2026-12-25', 'wrote mine'],
    ],
  ],
  [
    '@me',
    [
      ['2026-12-26', 'published mine', 'published unwritten'],
      ['2026-12-25', 'wrote mine'],
    ],
  ],
  ['@frie', [['2026-12-24', '@friend']]],
  ['nowhere', []],
])(
  'F54-AC11: Given deeds of every kind, When %s is searched for, Then only what has it is left',
  (q, days) => expect(told(ask(all, { q }))).toEqual(days),
)

test('F54-AC20, F54-AC11: Given deeds of every kind, When a word is searched for among those of one, Then both narrow what is left', () => {
  expect(told(ask(all, { kind: 'slides', q: 'plain' }))).toEqual([])
  expect(told(ask(all, { kind: 'notes', q: 'good' }))).toEqual([
    ['2026-12-27', ['good']],
  ])
})

test('F54-AC11, F54-AC14: Given notes on slides that nobody can read, When searched, Then what they were called finds those that are gone and not those that the operator hid', () => {
  const notes = [
    noteOn('gone', '2026-12-27 10:00', { note: 'of gone', ...goneSlide }),
    noteOn('hidden', '2026-12-27 11:00', { note: 'of hidden', ...hiddenSlide }),
  ]
  expect(told(ask({ notes }, { q: 'old title' }))).toEqual([
    ['2026-12-27', ['of gone']],
  ])
  expect(told(ask({ notes }, { q: '@gone-author' }))).toHaveLength(1)
  expect(told(ask({ notes }, { q: 'of hidden' }))).toHaveLength(1)
  // The title that the test gave the hidden slides before, and their speaker.
  expect(told(ask({ notes }, { q: 'title of hidden' }))).toEqual([])
  expect(told(ask({ notes }, { q: 'speaker' }))).toEqual([])
})

test('F54-AC13: Given eleven days, When ten are taken and then those after them, Then the last one comes alone and no other follows', () => {
  const days = ask({
    notes: Array.from({ length: 11 }, (_, n) =>
      noteOn('a', `2026-12-${String(n + 10)} 10:00`),
    ),
  })
  const first = takeDays(days, 10)
  expect(first.more).toBe(true)
  expect(first.days.map(({ key }) => key)).toEqual(
    days.slice(0, 10).map(({ key }) => key),
  )
  const then = takeDays(days, 10, first.days.at(-1)!.key)
  expect(told(then.days)).toEqual([['2026-12-10', ['Memo']]])
  expect(then.more).toBe(false)
  // A day that is not there any more still says where to go on.
  expect(takeDays(days, 1, '2026-12-11a').days[0]?.key).toBe('2026-12-11')
  expect(takeDays(days, 10, '2026-12-10')).toEqual({ days: [], more: false })
})

const night = { url: 'https://event.example/1', name: 'Night' }
const noon = { url: 'https://event.example/2', name: 'Noon' }
const at = new Map([
  ['a', night],
  ['b', noon],
  ['c', noon],
])
test.each([
  ['one slide of a gathering', ['a'], night],
  ['more slides of one than of the other', ['a', 'b', 'c'], noon],
  ['as many of both, the first one noted first', ['a', 'b'], night],
  ['as many of both, the other one noted first', ['b', 'a'], noon],
  [
    'many notes on one slide, and one on each of two',
    ['a', 'a', 'a', 'b', 'c'],
    noon,
  ],
  ['a slide of none', ['z'], null],
  ['none', [], null],
])(
  'F54-AC4: Given notes on %s, When the day is named, Then it is where most of the slides were presented',
  (_, decks, place) => {
    const notes = decks.map((deckId, n) =>
      noteOn(deckId, `2026-12-27 10:0${n}`),
    )
    const elsewhen = ['b', 'c'].map((deckId) =>
      noteOn(deckId, '2026-12-26 10:00'),
    )
    const named = gatheringsByDay([...notes, ...elsewhen], at)
    expect(named.get('2026-12-27') ?? null).toBe(place)
    expect(named.get('2026-12-26')).toBe(noon)
  },
)

test('F54-AC4: Given a note on slides that nobody can read any more, When the day is named, Then they count for no gathering', () => {
  const notes = [
    noteOn('a', '2026-12-27 10:00', goneSlide),
    noteOn('b', '2026-12-27 11:00'),
  ]
  expect([...gatheringsByDay(notes, at)]).toEqual([['2026-12-27', noon]])
  expect([...gatheringsByDay(notes.slice(0, 1), at)]).toEqual([])
})
