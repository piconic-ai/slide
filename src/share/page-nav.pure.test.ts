import { describe, expect, it } from 'vitest'
import {
  holdTotal,
  fractionOfPointer,
  pageNavLabelChars,
  pageAtFraction,
  pageOfSlidePath,
  pageNavLabel,
  pageNavState,
  seekFraction,
  seekKeyTarget,
  type PageNavState,
} from './page-nav'
import { MAX_PAGE } from './path'

it.each([null, 0, -2, NaN, 1.5])(
  'Given page %s, When building navigation, Then it is hidden',
  (page) => {
    expect(pageNavState(page, '24')).toEqual({ kind: 'hidden' })
  },
)

it.each(['0', '-3', '1e3', ' 5', '', undefined, '2', String(MAX_PAGE + 1)])(
  'Given total %s, When showing page 3, Then only the page is known',
  (total) => {
    expect(pageNavState(3, total)).toEqual({ kind: 'page', page: 3 })
  },
)

it.each([
  [1, '1', 1],
  [12, '024', 24],
  [MAX_PAGE, String(MAX_PAGE), MAX_PAGE],
] as const)(
  'Given page %i and total %s, When building navigation, Then seeking is available',
  (page, raw, total) => {
    expect(pageNavState(page, raw)).toEqual({ kind: 'seek', page, total })
  },
)

it.each([
  [1, 1, 0],
  [1, 5, 0],
  [2, 5, 0.25],
  [5, 5, 1],
  [6, 5, 1],
  [0, 5, 0],
])(
  'Given page %i of %i, When positioning the thumb, Then its fraction is %f',
  (page, total, expected) => {
    expect(seekFraction({ kind: 'seek', page, total })).toBe(expected)
  },
)

it.each([
  [0, 5, 1],
  [0.375, 5, 3],
  [1, 5, 5],
  [-1, 5, 1],
  [2, 5, 5],
  [NaN, 5, 1],
  [Infinity, 5, 5],
  [Infinity, 1, 1],
])(
  'Given fraction %s of a %i-page deck, When seeking, Then page %i is selected',
  (fraction, total, expected) => {
    expect(pageAtFraction(fraction, total)).toBe(expected)
  },
)

it.each([
  ['ArrowLeft', 3, 2],
  ['ArrowRight', 3, 4],
  ['Home', 3, 1],
  ['End', 3, 5],
  ['ArrowLeft', 1, 1],
  ['ArrowRight', 5, 5],
  ['ArrowLeft', 9, 5],
  ['Enter', 2, null],
] as const)(
  'Given %s on page %i of five, When seeking by key, Then the target is %s',
  (key, page, expected) => {
    expect(seekKeyTarget(key, page, 5)).toBe(expected)
  },
)

it.each<[PageNavState, string, string]>([
  [{ kind: 'hidden' }, '', ''],
  [{ kind: 'page', page: 12 }, '12', '12'],
  [{ kind: 'seek', page: 12, total: 24 }, '12 / 24', '12/24'],
])(
  'Given %j, When formatting normal and compact labels, Then they read "%s" and "%s"',
  (state, normal, compact) => {
    expect(pageNavLabel(state, false)).toBe(normal)
    expect(pageNavLabel(state, true)).toBe(compact)
  },
)

it.each([
  [undefined, null],
  ['', null],
  ['/@reader', null],
  ['/@reader/123', 1],
  ['/@reader/deck/12', 12],
  ['/@reader/deck/0', null],
  ['/@reader/deck/oops', null],
] as const)(
  'Given slide path %s, When reading its page, Then it yields %s',
  (path, page) => {
    expect(pageOfSlidePath(path)).toBe(page)
  },
)

describe('holdTotal', () => {
  const seek = (page: number, total: number): PageNavState => ({
    kind: 'seek',
    page,
    total,
  })
  it.each([
    [
      'the total is missing for a moment',
      seek(1, 3),
      { kind: 'page', page: 2 },
      seek(2, 3),
    ],
    [
      'the page is past the known total',
      seek(3, 3),
      { kind: 'page', page: 4 },
      { kind: 'page', page: 4 },
    ],
    ['the page is unknown', seek(2, 3), { kind: 'hidden' }, { kind: 'hidden' }],
    ['the total arrives', { kind: 'page', page: 1 }, seek(2, 3), seek(2, 3)],
    [
      'nothing was known',
      { kind: 'hidden' },
      { kind: 'page', page: 1 },
      { kind: 'page', page: 1 },
    ],
  ] as [string, PageNavState, PageNavState, PageNavState][])(
    'Given a known total, When %s, Then the state is as the reader should see it',
    (_name, previous, next, expected) => {
      expect(holdTotal(previous, next)).toEqual(expected)
    },
  )
})

it.each([
  [{ kind: 'seek', page: 3, total: 24 }, false, 7],
  [{ kind: 'seek', page: 3, total: 24 }, true, 5],
  [{ kind: 'seek', page: 1, total: 1 }, false, 5],
  [{ kind: 'seek', page: 9, total: 1000 }, false, 11],
  [{ kind: 'page', page: 12 }, false, 2],
  [{ kind: 'hidden' }, false, 0],
] as [PageNavState, boolean, number][])(
  'Given %j (compact %s), When sizing the label, Then it reserves %i characters',
  (state, compact, chars) => {
    expect(pageNavLabelChars(state, compact)).toBe(chars)
  },
)

it.each([
  [100, 100, 40, 0],
  [110, 100, 40, 0.25],
  [90, 100, 40, 0],
  [150, 100, 40, 1],
  [110, 100, 0, 0],
  [110, 100, -1, 0],
  [NaN, 100, 40, 0],
  [110, NaN, 40, 0],
  [110, 100, NaN, 0],
])(
  'Given pointer %s and track at %s of width %s, when measured, then the fraction is %s',
  (x, left, width, expected) => {
    expect(fractionOfPointer(x, left, width)).toBe(expected)
  },
)
