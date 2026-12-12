import { expect, it } from 'vitest'
import { flipStep, flipsToPage } from './reading-flip'

it.each([
  { known: [], latest: 'a', max: 1, kind: 'more', signatures: ['a'] },
  { known: ['a'], latest: 'b', max: 2, kind: 'more', signatures: ['a', 'b'] },
  {
    known: ['a', 'b', 'c'],
    latest: 'b',
    max: 4,
    kind: 'more',
    signatures: ['a', 'b', 'c', 'b'],
  },
  {
    known: ['a', 'b'],
    latest: 'b',
    max: 2,
    kind: 'end',
    signatures: ['a', 'b'],
  },
  {
    known: ['a', 'b'],
    latest: 'a',
    max: 2,
    kind: 'end',
    signatures: ['a', 'b'],
  },
])(
  'F49-AC49 Given $known and limit $max, When observing $latest, Then return $kind with a fresh signature list',
  ({ known, latest, max, kind, signatures }) => {
    const step = flipStep(Object.freeze(known), latest, max)
    expect(step).toEqual({ kind, signatures })
    if (step.kind !== 'overflow') expect(step.signatures).not.toBe(known)
  },
)

it('F49-AC49 Given a full list, When another page appears, Then report overflow', () => {
  expect(flipStep(['a'], 'b', 1)).toEqual({ kind: 'overflow' })
})

it.each([0, -1, NaN, 1.5])(
  'F49-AC49 Given invalid limit %s, When observing the first page, Then report overflow',
  (max) => {
    expect(flipStep([], 'a', max)).toEqual({ kind: 'overflow' })
  },
)

it.each([
  { sequence: ['a', 'b', 'c', 'c'], total: 3 },
  { sequence: ['a', 'b', 'c', 'a'], total: 3 },
  // A later page that looks like the first is indistinguishable from a wrap to page one.
  { sequence: ['a', 'b', 'a'], total: 2 },
  { sequence: ['a', 'a'], total: 1 },
  { sequence: ['', ''], total: 1 },
])(
  'F49-AC49 Given signatures $sequence, When turning until the end, Then count $total pages',
  ({ sequence, total }) => {
    let known: readonly string[] = []
    for (const [index, latest] of sequence.entries()) {
      const step = flipStep(known, latest, 10)
      expect(step.kind).toBe(index === sequence.length - 1 ? 'end' : 'more')
      if (step.kind !== 'overflow') known = step.signatures
    }
    expect(known).toHaveLength(total)
  },
)

const deck = ['a', 'b', 'c', 'b', 'd']
it.each([
  { signatures: deck, page: 4, current: 'b', flips: 0 },
  { signatures: deck, page: 4, current: 'a', flips: 3 },
  { signatures: deck, page: 5, current: 'b', flips: 3 },
  { signatures: deck, page: 2, current: 'c', flips: null },
  { signatures: deck, page: 6, current: 'a', flips: null },
  { signatures: deck, page: 4, current: 'unknown', flips: 3 },
  { signatures: [], page: 1, current: 'a', flips: null },
])(
  'F49-AC49 Given $signatures showing $current, When requesting page $page, Then return $flips',
  ({ signatures, page, current, flips }) => {
    expect(flipsToPage(signatures, page, current)).toBe(flips)
  },
)

it.each([0, -1, 1.5, NaN])(
  'F49-AC49 Given a counted deck, When requesting invalid page %s, Then return null',
  (page) => {
    expect(flipsToPage(deck, page, 'a')).toBeNull()
  },
)
