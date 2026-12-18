import { percentile } from '../load/stats.mjs'
import { roundTrips } from './trips.mjs'

/** @typedef {Parameters<typeof roundTrips>[0]} Trips */
/** @typedef {{ firstMs: number, wholeMs: number, trips: Trips, firstTrips: Trips }} Run */

/** @param {number[]} times */
function latency(times) {
  const sorted = times.sort((a, b) => a - b)
  return {
    p50: Math.round(percentile(sorted, 50) * 10) / 10,
    p90: Math.round(percentile(sorted, 90) * 10) / 10,
  }
}

/**
 * @param {number[]} counts One count per reader, with at least one reader.
 */
function median(counts) {
  const sorted = counts.sort((a, b) => a - b)
  const middle = (sorted.length - 1) / 2
  return (sorted[Math.floor(middle)] + sorted[Math.ceil(middle)]) / 2
}

/** @param {ReturnType<typeof roundTrips>[]} counts */
function medianD1(counts) {
  return {
    serial: median(counts.map(({ d1 }) => d1.serial)),
    total: median(counts.map(({ d1 }) => d1.total)),
    primary: median(counts.map(({ d1 }) => d1.primary)),
  }
}

/** @param {readonly Run[]} runs */
export function summarizeCell(runs) {
  if (runs.length === 0) {
    return { n: 0, first: null, whole: null, firstD1: null, d1: null, r2: null }
  }
  const counts = runs.map((run) => roundTrips(run.trips))
  return {
    n: runs.length,
    first: latency(runs.map((run) => run.firstMs)),
    whole: latency(runs.map((run) => run.wholeMs)),
    firstD1: medianD1(runs.map((run) => roundTrips(run.firstTrips))),
    d1: medianD1(counts),
    r2: {
      serial: median(counts.map(({ r2 }) => r2.serial)),
      total: median(counts.map(({ r2 }) => r2.total)),
    },
  }
}

/** @param {readonly number[]} values */
export function spreadOf(values) {
  if (values.length === 0) return null
  const min = Math.min(...values)
  const max = Math.max(...values)
  return { min, max, range: max - min }
}
