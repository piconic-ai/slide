import { expect, test } from 'vitest'
import { availability } from './availability'
const snapshot = { title: 'Old', authorHandle: 'former', slug: 'old' }
const live = {
  title: 'New',
  handle: 'writer',
  slug: 'current',
  deletedAt: null,
  hiddenAt: null,
  suspendedUser: null,
  deploymentId: 'ready',
}
const gone = { kind: 'gone', title: 'Old', author: 'former' }
test.each([
  { slug: null, handle: null, deploymentId: null },
  { deletedAt: 0 },
  { deploymentId: null },
  { handle: null },
  { handle: 'bad/handle' },
  { suspendedUser: 'author' },
])(
  'F48-AC28: Given an unavailable deck %j, when listed, then only the snapshot identifies it',
  (change) => {
    expect(availability(snapshot, { ...live, ...change })).toEqual(gone)
  },
)
test('F48-AC29: Given an operator takedown, when the deck is also deleted, private and suspended, then all identifying fields are absent', () => {
  expect(
    availability(snapshot, {
      ...live,
      hiddenAt: 0,
      deletedAt: 1,
      deploymentId: null,
      suspendedUser: 'author',
    }),
  ).toEqual({ kind: 'hidden' })
})
test('F48-AC29: Given a taken-down deck whose row was purged, when its notes are listed, then the blanked snapshot still shows nothing that identifies it', () => {
  expect(
    availability(
      { title: '', authorHandle: '', slug: 'old' },
      {
        ...live,
        slug: null,
        handle: null,
        deploymentId: null,
        hiddenAt: null,
      },
    ),
  ).toEqual({ kind: 'hidden' })
})
test('F48-AC30: Given a private deck, when republished, then the same snapshot opens its current address and title', () => {
  expect(availability(snapshot, { ...live, deploymentId: null })).toEqual(gone)
  expect(availability(snapshot, live)).toEqual({
    kind: 'readable',
    title: 'New',
    author: 'writer',
    handle: 'writer',
    slug: 'current',
  })
  expect(availability(snapshot, { ...live, title: null })).toMatchObject({
    title: 'current',
  })
})
