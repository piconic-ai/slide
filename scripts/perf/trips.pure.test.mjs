import { describe, expect, it } from 'vitest'
import { roundTrips } from './trips.mjs'

/**
 * @param {number} startedAt
 * @param {number} endedAt
 * @param {'primary' | 'replica'} place
 */
function d1(startedAt, endedAt, place = 'primary') {
  return {
    kind: /** @type {const} */ ('d1'),
    place,
    delayMs: 0,
    startedAt,
    endedAt,
    sqls: ['SELECT 1'],
  }
}

/**
 * @param {number} startedAt
 * @param {number} endedAt
 */
function r2(startedAt, endedAt) {
  return /** @type {const} */ ({
    kind: 'r2',
    place: 'r2',
    delayMs: 0,
    startedAt,
    endedAt,
  })
}

describe('roundTrips', () => {
  it('PERF-AC5: Given no trips, When counted, Then all counts are zero', () => {
    expect(roundTrips([])).toEqual({
      d1: { serial: 0, total: 0, primary: 0 },
      r2: { serial: 0, total: 0 },
    })
  })

  it('PERF-AC5: Given disjoint trips in reverse order, When counted, Then all are serial', () => {
    expect(roundTrips([d1(8, 9), d1(4, 6), d1(0, 3)]).d1.serial).toBe(3)
  })

  it('PERF-AC5: Given parallel trips, When counted, Then only one fits in a serial sequence', () => {
    expect(roundTrips([r2(0, 4), r2(1, 5), r2(2, 3)]).r2).toEqual({
      serial: 1,
      total: 3,
    })
  })

  it('PERF-AC5: Given one long trip spanning three short trips, When counted, Then the longest sequence has three trips', () => {
    const trips = [d1(0, 400), d1(0, 100), d1(100, 200), d1(200, 300)]
    expect(roundTrips(trips).d1).toEqual({ serial: 3, total: 4, primary: 4 })
  })

  it('PERF-AC5: Given touching trips including a zero duration, When counted, Then equal endpoints are allowed', () => {
    expect(roundTrips([r2(2, 2), r2(0, 2), r2(2, 4)]).r2.serial).toBe(3)
  })

  it('PERF-AC5: Given mixed kinds and places, When counted, Then each kind has its own sequence and only primary D1 trips count as primary', () => {
    const trips = [d1(0, 4), r2(0, 2), d1(1, 3), r2(2, 5), d1(4, 6, 'replica')]
    expect(roundTrips(trips)).toEqual({
      d1: { serial: 2, total: 3, primary: 2 },
      r2: { serial: 2, total: 2 },
    })
  })
})
