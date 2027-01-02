// Which test file runs in which of CI's shards. Vitest splits files by a hash
// of their paths, whatever they take, so by chance the slowest shard had 1.8
// times the work of the fastest, and CI waited for it.

/** Seconds a file takes besides its tests: loading it and what it imports. */
const LOADING = 2.4

/**
 * Seconds taken for a file that shard-times.json does not list: the mean of
 * the files too fast to be listed. A new file counts as one until the times
 * are measured again, so the list never has to be up to date.
 */
const UNLISTED = 3

/**
 * What the first shard does besides tests (formatting, lint, types and the
 * builds of the Workers), as seconds of its test workers.
 */
export const FIRST_SHARD_HEAD_START = 110

/** Seconds a file is expected to take. */
export const expectedSeconds = (path, times) =>
  LOADING + (Object.hasOwn(times, path) ? times[path] : UNLISTED)

const byPath = (a, b) => (a < b ? -1 : a > b ? 1 : 0)

/** The slowest files first: one started last would keep its shard waiting. */
export const slowestFirst = (paths, times) =>
  [...paths].sort(
    (a, b) =>
      expectedSeconds(b, times) - expectedSeconds(a, times) || byPath(a, b),
  )

/**
 * Splits the files into `count` shards of about the same expected time: each
 * file, the slowest first, goes to the shard with the least so far. Every
 * shard works this out by itself, so the answer depends on nothing but the
 * arguments, and not on the order of `paths`.
 *
 * @param {string[]} paths
 * @param {Record<string, number>} times Seconds of tests by path.
 * @param {number} count
 * @returns {string[][]}
 */
export function planShards(paths, times, count) {
  const shards = Array.from({ length: count }, (_, index) => ({
    seconds: index === 0 && count > 1 ? FIRST_SHARD_HEAD_START : 0,
    paths: [],
  }))
  for (const path of slowestFirst(paths, times)) {
    const least = shards.reduce((a, b) => (b.seconds < a.seconds ? b : a))
    least.seconds += expectedSeconds(path, times)
    least.paths.push(path)
  }
  return shards.map((shard) => shard.paths)
}
