import { describe, expect, it } from 'vitest'
import { spreadOf, summarizeCell } from './cells.mjs'

const d1 = /** @type {const} */ ({
  kind: 'd1',
  place: 'primary',
  startedAt: 0,
  endedAt: 1,
  delayMs: 0,
})
const r2 = /** @type {const} */ ({
  kind: 'r2',
  place: 'r2',
  startedAt: 0,
  endedAt: 1,
  delayMs: 0,
})
const run = {
  firstMs: 10,
  wholeMs: 50,
  firstTrips: [{ ...d1, sqls: ['SELECT 1'] }],
  trips: [{ ...d1, sqls: ['SELECT 1'] }, r2],
}

describe('summarizeCell', () => {
  it('PERF-AC4: Given no runs, When summarized, Then only the sample size is zero and all metrics are null', () => {
    expect(summarizeCell([])).toEqual({
      n: 0,
      first: null,
      whole: null,
      firstD1: null,
      d1: null,
      r2: null,
    })
  })

  it('PERF-AC4: Given one run, When summarized, Then both ranks and all counts match that reader', () => {
    expect(summarizeCell([run])).toEqual({
      n: 1,
      first: { p50: 10, p90: 10 },
      whole: { p50: 50, p90: 50 },
      firstD1: { serial: 1, total: 1, primary: 1 },
      d1: { serial: 1, total: 1, primary: 1 },
      r2: { serial: 1, total: 1 },
    })
  })

  it('PERF-AC4: Given two readers, When summarized, Then times use nearest ranks and trip counts average the middle pair', () => {
    const busy = { ...run, trips: [...run.trips, ...run.trips, ...run.trips] }
    expect(
      summarizeCell([
        busy,
        { firstMs: 5, wholeMs: 70, trips: [], firstTrips: [] },
      ]),
    ).toEqual({
      n: 2,
      first: { p50: 5, p90: 10 },
      whole: { p50: 50, p90: 70 },
      firstD1: { serial: 0.5, total: 0.5, primary: 0.5 },
      d1: { serial: 0.5, total: 1.5, primary: 1.5 },
      r2: { serial: 0.5, total: 1.5 },
    })
  })

  it('PERF-AC4: Given fractional times and parallel reads, When summarized, Then timings round to tenths and first D1 counts exclude later reads', () => {
    const replica = {
      ...d1,
      place: /** @type {const} */ ('replica'),
      sqls: ['SELECT 2'],
    }
    const firstTrips = [...run.firstTrips, replica]
    const summary = summarizeCell([
      {
        firstMs: 10.15,
        wholeMs: 50.04,
        firstTrips,
        trips: [
          ...firstTrips,
          { ...d1, startedAt: 11, endedAt: 12, sqls: ['SELECT 3'] },
        ],
      },
    ])
    expect(summary.first).toEqual({ p50: 10.2, p90: 10.2 })
    expect(summary.whole).toEqual({ p50: 50, p90: 50 })
    expect(summary.firstD1).toEqual({ serial: 1, total: 2, primary: 1 })
    expect(summary.d1).toEqual({ serial: 2, total: 3, primary: 2 })
  })

  it('PERF-AC4: Given eleven readers with outliers, When summarized, Then p90 uses rank ten and counts use the middle reader value', () => {
    const runs = Array.from({ length: 11 }, (_, i) => ({
      firstMs: 11 - i,
      wholeMs: 20 + i,
      firstTrips: i < 5 ? [] : run.firstTrips,
      trips: i < 5 ? [] : run.trips,
    }))
    expect(summarizeCell(runs)).toEqual({
      n: 11,
      first: { p50: 6, p90: 10 },
      whole: { p50: 25, p90: 29 },
      firstD1: { serial: 1, total: 1, primary: 1 },
      d1: { serial: 1, total: 1, primary: 1 },
      r2: { serial: 1, total: 1 },
    })
  })
})

describe('spreadOf', () => {
  it('PERF-AC8: Given no values, When measured, Then spread is null', () => {
    expect(spreadOf([])).toBeNull()
  })
  it('PERF-AC8: Given one value, When measured, Then the range is zero', () => {
    expect(spreadOf([4])).toEqual({ min: 4, max: 4, range: 0 })
  })
  it('PERF-AC8: Given unsorted values, When measured, Then the range spans both extremes', () => {
    expect(spreadOf([2, 3.5, 0.5, 1])).toEqual({ min: 0.5, max: 3.5, range: 3 })
  })
})
