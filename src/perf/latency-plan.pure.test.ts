import { expect, test } from 'vitest'
import { delayMs, placeOfD1 } from './latency-plan'

test('PERF-AC1: Given the same seed and index, When a run repeats, Then the delay matches', () => {
  const leg = { ms: 100, jitterMs: 80 }
  expect(delayMs(leg, 'run', 7)).toBe(delayMs(leg, 'run', 7))
})

test('PERF-AC1: Given jitter, When the seed or index changes, Then the delay can change', () => {
  const leg = { ms: 1000, jitterMs: 1000 }
  const first = delayMs(leg, 'a', 0)
  expect(delayMs(leg, 'b', 0)).not.toBe(first)
  expect(delayMs(leg, 'a', 1)).not.toBe(first)
})

test.each([
  { ms: 100, jitterMs: 30 },
  { ms: 10, jitterMs: 30 },
])(
  'PERF-AC1: Given $ms ms ± $jitterMs ms, When sampling 1000 trips, Then delays stay within bounds',
  (leg) => {
    const delays = Array.from({ length: 1000 }, (_, i) =>
      delayMs(leg, 'run', i),
    )
    expect(delays.every(Number.isInteger)).toBe(true)
    expect(Math.min(...delays)).toBeGreaterThanOrEqual(
      Math.max(0, leg.ms - leg.jitterMs),
    )
    expect(Math.max(...delays)).toBeLessThanOrEqual(leg.ms + leg.jitterMs)
  },
)

test('PERF-AC1: Given zero jitter, When a trip is sampled, Then the delay equals ms', () => {
  expect(delayMs({ ms: 42, jitterMs: 0 }, 'run', 0)).toBe(42)
})

test.each([-1, NaN, Infinity, -Infinity])(
  'PERF-AC1: Given %s in either field, When sampling a trip, Then it throws RangeError',
  (value) => {
    expect(() => delayMs({ ms: value, jitterMs: 0 }, 'run', 0)).toThrow(
      RangeError,
    )
    expect(() => delayMs({ ms: 0, jitterMs: value }, 'run', 0)).toThrow(
      RangeError,
    )
  },
)

const bookmark = '00000001-00000001-00000001-' + 'a'.repeat(32)
test.each([null, 'first-primary', bookmark])(
  'PERF-AC2: Given constraint %s, When reading, Then D1 uses the primary',
  (constraint) => {
    expect(placeOfD1(constraint, ['select 1'])).toBe('primary')
  },
)

test.each([
  { sqls: ['select 1'] },
  { sqls: ['with t as (select 1) select * from t'] },
  { sqls: ['  SELECT 1'] },
  { sqls: ['select 1', 'select 2'] },
])(
  'PERF-AC2: Given first-unconstrained, When running $sqls, Then D1 uses the replica',
  ({ sqls }) => {
    expect(placeOfD1('first-unconstrained', sqls)).toBe('replica')
  },
)

test.each([
  { sqls: ['insert into t values (1)'] },
  { sqls: ['update t set x = 2'] },
  { sqls: ['delete from t'] },
  { sqls: ['select 1', 'insert into t values (1)'] },
  { sqls: [] },
])(
  'PERF-AC2: Given first-unconstrained, When running $sqls, Then D1 uses the primary',
  ({ sqls }) => {
    expect(placeOfD1('first-unconstrained', sqls)).toBe('primary')
  },
)
