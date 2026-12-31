// Reads how long each test file took from the logs of CI, for shard-times.json.

/** Files with less than this many seconds of tests are not listed. */
export const LISTED_FROM = 12

const SHARD = /^Tests \(non-pure shard \d+\/\d+\)\t/
const COLOUR = /(?:\u001b|\^\[)\[[0-9;]*m/g
const FILE =
  /[✓❯] (\S+\.(?:test|spec)\.\w+) \(\d+ tests?[^)]*\) (\d+(?:\.\d+)?)(ms|s)\b/

/**
 * Seconds of tests by file, from what `gh run view <id> --log` prints. Only
 * the shards count: the jobs on Firefox and WebKit run some of the same files.
 * A file can appear twice, as quarantined tests run again by themselves; the
 * longer time is the one of its other tests.
 */
export function timesInLog(log) {
  const times = new Map()
  for (const line of log.split('\n')) {
    if (!SHARD.test(line)) continue
    const found = FILE.exec(line.replace(COLOUR, ''))
    if (!found) continue
    const [, path, time, unit] = found
    const seconds = unit === 'ms' ? Number(time) / 1000 : Number(time)
    times.set(path, Math.max(seconds, times.get(path) ?? 0))
  }
  return times
}

const median = (values) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]

/** The list to write, from the times of several runs: the medians, by path. */
export function listedTimes(runs) {
  const all = new Map()
  for (const times of runs)
    for (const [path, seconds] of times)
      all.set(path, [...(all.get(path) ?? []), seconds])
  return Object.fromEntries(
    [...all]
      .map(([path, seconds]) => [path, Math.round(median(seconds))])
      .filter(([, seconds]) => seconds >= LISTED_FROM)
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  )
}
