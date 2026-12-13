import { expect, test } from 'vitest'
import { noteLook } from './list'
import { noteListPolicy } from './list-policy'

const base = "default-src 'none'; img-src 'self' https://*.slideusercontent.com"
const deck = {
  look: noteLook({
    kind: 'deck',
    contentBase: null,
    deploymentId: 'version',
    coverPath: null,
    page: 3,
    avatarUrl: null,
  }),
}
const external = (listingId: number | null) => ({
  look: noteLook({ kind: 'external', listingId }),
})

test.each([
  { given: 'an empty list', notes: [] },
  { given: 'only a deck note', notes: [deck] },
  { given: 'an external note with a title cover', notes: [external(null)] },
  {
    given: 'only closed notes',
    notes: [
      { look: noteLook({ kind: 'hidden' }) },
      { look: noteLook({ kind: 'gone' }) },
    ],
  },
])(
  'F48-AC54: Given $given When choosing the list policy Then it keeps the base policy',
  ({ notes }) => {
    expect(noteListPolicy(base, notes)).toBe(base)
  },
)

test('F48-AC54: Given a deck and an external cover When choosing the list policy Then only img-src gains https:', () => {
  const directives = noteListPolicy(base, [deck, external(1)])
    .split(';')
    .map((part) => part.trim())
  expect(directives.find((part) => part.startsWith('img-src '))).toBe(
    "img-src 'self' https://*.slideusercontent.com https:",
  )
  expect(directives.filter((part) => !part.startsWith('img-src '))).toEqual([
    "default-src 'none'",
  ])
})
