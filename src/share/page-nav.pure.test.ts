import { expect, it } from 'vitest'
import {
  pageAtFraction,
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
