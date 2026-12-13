import { expect, test } from 'vitest'
import {
  charsOf,
  MIN_CHARS_PER_PAGE,
  maxBodyBytes,
  parseTranslationLimits,
  reservationOf,
  withinCaps,
} from './limits'

const policy = {
  monthlyBudgetUnits: 2000,
  authorMonthlyBudgetUnits: 200,
  unitsPerMillionChars: 400,
  authorWindowSeconds: 3600,
  authorPagesPerWindow: 100,
}
const caps = { maxSentences: 2, maxSentenceChars: 3, maxTotalChars: 5 }
const setting = { ...policy, ...caps, uncheckedSentencesAccepted: true }
const limits = { kind: 'on', ...policy, caps } as const
const input = { ownerUserId: 'alice', sentences: ['hi', '🌍'], now: 10_000 }

test('F50-AC26: Given no author monthly budget, When parsed, Then translation is off', () => {
  const { authorMonthlyBudgetUnits: _budget, ...rest } = setting
  expect(parseTranslationLimits(rest)).toEqual({ kind: 'off' })
})

test.each([-1, 1.5])(
  'F50-AC26: Given an author monthly budget of %d units, When parsed, Then translation is off',
  (authorMonthlyBudgetUnits) => {
    expect(
      parseTranslationLimits({ ...setting, authorMonthlyBudgetUnits }),
    ).toEqual({ kind: 'off' })
  },
)

test.each([0, policy.monthlyBudgetUnits + 1])(
  'F50-AC26: Given an author monthly budget of %d units, When parsed, Then translation is on with that budget',
  (authorMonthlyBudgetUnits) => {
    expect(
      parseTranslationLimits({ ...setting, authorMonthlyBudgetUnits }),
    ).toEqual({ ...limits, authorMonthlyBudgetUnits })
  },
)

test('F50-AC26: Given an author budget of 200 units and a price of 450 units per million characters, When a reservation is made, Then the author can use 444444 characters that month', () => {
  expect(
    reservationOf({ ...limits, unitsPerMillionChars: 450 }, input)
      .authorMonthlyChars,
  ).toBe(444_444)
})

test.each([undefined, null, {}])(
  'Given no setting, When parsed, Then translation is off',
  (value) => {
    expect(parseTranslationLimits(value)).toEqual({ kind: 'off' })
  },
)

test('Given a setting with every value, When parsed, Then translation is on with those values', () => {
  expect(parseTranslationLimits(setting)).toEqual(limits)
})

test.each([
  { ...setting, uncheckedSentencesAccepted: undefined },
  { ...setting, uncheckedSentencesAccepted: false },
  { ...setting, uncheckedSentencesAccepted: 'yes' },
])(
  'Given a setting without the acknowledgement that sentences are not checked, When parsed, Then translation is off',
  (value) => {
    expect(parseTranslationLimits(value)).toEqual({ kind: 'off' })
  },
)

test.each([
  { ...policy, maxSentences: 2, maxSentenceChars: 3 },
  { ...setting, monthlyBudgetUnits: -1 },
  { ...setting, authorWindowSeconds: '3600' },
  { ...setting, maxSentences: 1.5 },
  { ...setting, unitsPerMillionChars: 0 },
  { ...setting, extra: 1 },
  { ...setting, maxTotalChars: 1_000_000_001 },
  { ...setting, authorWindowSeconds: 0 },
  { ...setting, authorPagesPerWindow: -1 },
  { ...setting, maxSentenceChars: 1.5 },
  { ...setting, unitsPerMillionChars: 1e-310 },
])(
  'Given a setting with one mistaken value, When parsed, Then translation is off',
  (value) => {
    expect(parseTranslationLimits(value)).toEqual({ kind: 'off' })
  },
)

test('Given a budget of zero, When parsed, Then translation is on, with nothing to spend', () => {
  expect(parseTranslationLimits({ ...setting, monthlyBudgetUnits: 0 })).toEqual(
    {
      ...limits,
      monthlyBudgetUnits: 0,
    },
  )
})

test('F50-AC19: Given sentences exactly at every cap, When checked, Then they fit', () => {
  expect(withinCaps(['ab🌍', 'cd'], caps)).toBe(true)
})

test('F50-AC19: Given one sentence more than the cap, When checked, Then they do not fit', () => {
  expect(withinCaps(['a', 'b', 'c'], caps)).toBe(false)
})

test('F50-AC19: Given one sentence one character over its cap, When checked, Then they do not fit', () => {
  expect(withinCaps(['abcd'], caps)).toBe(false)
})

test('F50-AC19: Given sentences one character over the total, When checked, Then they do not fit', () => {
  expect(withinCaps(['abc', 'def'], caps)).toBe(false)
})

test('F50-AC19: Given an emoji outside the basic plane, When counted, Then it is one character', () => {
  expect(charsOf(['🌍'])).toBe(1)
})

test('F50-AC14: Given a budget and a price, When a reservation is made, Then the month pays for the budget divided by the price', () => {
  expect(reservationOf(limits, input).monthlyChars).toBe(5_000_000)
})

test('F50-AC14: Given the last second of a month and the first second of the next, When reservations are made, Then their months start a month apart, in UTC', () => {
  const january = Date.UTC(2027, 0, 1) / 1000
  expect(reservationOf(limits, { ...input, now: january - 1 }).monthStart).toBe(
    Date.UTC(2026, 11, 1) / 1000,
  )
  expect(reservationOf(limits, { ...input, now: january }).monthStart).toBe(
    january,
  )
})

test('F50-AC16: Given a window in seconds, When a reservation is made, Then the window starts that long before now', () => {
  expect(reservationOf(limits, input)).toMatchObject({
    windowStart: 6400,
    pagesPerWindow: 100,
    now: 10_000,
    ownerUserId: 'alice',
  })
})

test('F50-AC14: Given a page shorter than the minimum, When a reservation is made, Then it is counted as the minimum', () => {
  expect(reservationOf(limits, input).chars).toBe(MIN_CHARS_PER_PAGE)
})

test.each([
  [1, 3, 333_333],
  [21, 0.07, 300_000_000],
  [99, 1.1, 90_000_000],
])(
  'F50-AC14: Given a budget of %i units and a price of %d units, When a reservation is made, Then the month pays for %i characters, rounded down',
  (monthlyBudgetUnits, unitsPerMillionChars, monthlyChars) => {
    const on = { ...limits, monthlyBudgetUnits, unitsPerMillionChars }
    expect(reservationOf(on, input).monthlyChars).toBe(monthlyChars)
  },
)

test('F50-AC14: Given a page longer than the minimum, When a reservation is made, Then it is counted by its own characters', () => {
  const length = MIN_CHARS_PER_PAGE + 1
  expect(
    reservationOf(limits, { ...input, sentences: ['🌍'.repeat(length)] }).chars,
  ).toBe(length)
})

test('F50-AC19: Given caps, When the largest body is worked out, Then a body of the worst case still fits', () => {
  const json = JSON.stringify({
    target: 'en',
    texts: ['🌍'.repeat(3), '🌍'.repeat(2)],
  })
  const escaped = json.replaceAll('🌍', '\\ud83c\\udf0d')
  expect(new TextEncoder().encode(escaped).length).toBeLessThanOrEqual(
    maxBodyBytes(caps),
  )
})
