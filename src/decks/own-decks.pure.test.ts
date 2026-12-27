import { expect, test } from 'vitest'
import {
  externalStateOf,
  ownDeckName,
  toOwnDeck,
  type OwnDeckRow,
} from './own-decks'
import { coloursOf } from './slide-colours'

const row = (changes: Partial<OwnDeckRow> = {}): OwnDeckRow => ({
  id: 'deck-1',
  slug: 'talk',
  created_at: 10,
  public_deployment_id: null,
  paused_at: null,
  hidden_at: null,
  first_published_at: null,
  shown_id: null,
  shown_title: null,
  shown_cover_path: null,
  newest_ready_at: null,
  external_url: null,
  frame_refusal: null,
  external_title: null,
  external_published_at: null,
  colours: null,
  ...changes,
})

test.each([
  ['never published', {}, false],
  ['public', { public_deployment_id: 'd1' }, true],
  [
    'public but hidden by an operator',
    { public_deployment_id: 'd1', hidden_at: 5 },
    false,
  ],
  // A paused deck holds no public pointer, but the two are told apart anyway.
  ['paused', { paused_at: 5 }, false],
  [
    'a public pointer beside a pause',
    { public_deployment_id: 'd1', paused_at: 5 },
    false,
  ],
] as const)(
  'Given a slide that is %s, When it is told for the list, Then readers can open it: %s',
  (_state, changes, isPublic) => {
    expect(toOwnDeck(row(changes)).isPublic).toBe(isPublic)
  },
)

test('Given a slide nothing was received for, When it is told for the list, Then it shows no version, is named by its URL name and dated by its creation', () => {
  const deck = toOwnDeck(row())
  expect(deck.shown).toBeNull()
  expect(ownDeckName(deck)).toBe('talk')
  expect(deck.updatedAt).toBe(10)
})

test.each([
  ['a title', 'My <b>talk</b>', 'My <b>talk</b>'],
  ['no title', null, 'talk'],
  // An empty title is a title the author gave; it is not replaced.
  ['an empty title', '', ''],
])(
  'Given a slide whose shown version has %s, When it is named, Then the name is %j',
  (_case, title, name) => {
    const deck = toOwnDeck(
      row({ shown_id: 'd1', shown_title: title, newest_ready_at: 20 }),
    )
    expect(ownDeckName(deck)).toBe(name)
    expect(deck.updatedAt).toBe(20)
  },
)

const elsewhere = {
  external_url: 'https://slides.example/talk',
  external_title: 'Elsewhere',
}
test.each([
  ['was never public', {}, 'draft'],
  ['is public', { first_published_at: 5, external_published_at: 5 }, 'public'],
  ['was public before', { first_published_at: 5 }, 'paused'],
] as const)(
  'F47-AC63: Given an external slide that %s, When its author edits it, Then that is told apart from the two others',
  (_case, changes, state) => {
    const deck = toOwnDeck(row({ ...elsewhere, ...changes }))
    if (!('external' in deck)) throw new Error('Not an external slide')
    expect(externalStateOf(deck)).toBe(state)
  },
)

test.each([
  ['here', {}, coloursOf('deck-1')],
  ['on another site', elsewhere, coloursOf(elsewhere.external_url)],
])(
  'F52-AC2, F52-AC3: Given a slide %s, When it is told for the list, Then it has the colours its author chose, or else its own',
  (_where, changes, own) => {
    const coloursFor = (colours: OwnDeckRow['colours']) =>
      toOwnDeck(row({ ...changes, colours })).colours
    expect(coloursFor(null)).toBe(own)
    expect(coloursFor('ramune')).toBe('ramune')
    expect(coloursFor('grape')).toBe('grape')
  },
)
