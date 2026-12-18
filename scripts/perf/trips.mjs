/**
 * @typedef {import('../../src/perf/test-latency').Trip} RecordedTrip
 * @typedef {Omit<RecordedTrip, 'sqls'> & { sqls?: readonly string[] }} Trip
 */

/** @param {Trip[]} trips */
function serialCount(trips) {
  // The earliest finish leaves the most room for subsequent trips.
  // At equal finishes, take a nonempty trip before any zero-duration trips.
  const ordered = trips.sort(
    (a, b) => a.endedAt - b.endedAt || a.startedAt - b.startedAt,
  )
  let end = -Infinity
  let count = 0
  for (const trip of ordered) {
    if (trip.startedAt < end) continue
    end = trip.endedAt
    count++
  }
  return count
}

/** @param {readonly Trip[]} trips */
export function roundTrips(trips) {
  const d1 = trips.filter((trip) => trip.kind === 'd1')
  const r2 = trips.filter((trip) => trip.kind === 'r2')
  return {
    d1: {
      serial: serialCount(d1),
      total: d1.length,
      primary: d1.filter((trip) => trip.place === 'primary').length,
    },
    r2: { serial: serialCount(r2), total: r2.length },
  }
}
