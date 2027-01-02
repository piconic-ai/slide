import { expect, test } from 'vitest'
import type { CoverOf } from '../covers/small-cover-path'
import { noteListPolicy } from './list-policy'

const base = "default-src 'none'; img-src 'self' https://*.slideusercontent.com"
const on = (cover: CoverOf | null) => ({
  look: {
    kind: 'open',
    deckId: null,
    slide: {
      title: 'Talk',
      speaker: null,
      event: null,
      href: '/talk',
      cover,
      colours: 'mikan',
      under: null,
      ownCover: false,
      previewPages: [],
    },
  } as const,
})
const deck = on({ kind: 'deployment', id: 'version' })
const closed = { look: { kind: 'closed' } as const }

test.each([
  { given: 'an empty list', notes: [] },
  { given: 'only a deck note', notes: [deck] },
  { given: 'an external note with a title cover', notes: [on(null)] },
  {
    given: 'only closed notes',
    notes: [closed, closed],
  },
])(
  'F48-AC93: Given $given When choosing the list policy Then it keeps the base policy',
  ({ notes }) => {
    expect(noteListPolicy(base, notes)).toBe(base)
  },
)

test('F48-AC93: Given a deck and an external cover When choosing the list policy Then only img-src gains https:', () => {
  const directives = noteListPolicy(base, [
    deck,
    on({ kind: 'external-talk', id: 1 }),
  ])
    .split(';')
    .map((part) => part.trim())
  expect(directives.find((part) => part.startsWith('img-src '))).toBe(
    "img-src 'self' https://*.slideusercontent.com https:",
  )
  expect(directives.filter((part) => !part.startsWith('img-src '))).toEqual([
    "default-src 'none'",
  ])
})
