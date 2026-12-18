/**
 * @typedef {{ region: string, screen: string } & ReturnType<typeof import('./cells.mjs').summarizeCell>} Cell
 * @typedef {{ commit: string, tablesVersion: string, seed: string, cache: 'cold' | 'warm', reads: 'replica' | 'primary', cells: readonly Cell[] }} Report
 */

/**
 * @param {string} a
 * @param {string} b
 */
function compare(a, b) {
  return a < b ? -1 : a > b ? 1 : 0
}

/**
 * @param {Omit<Report, 'cache' | 'reads'> & { cache: string, reads: string }} input
 * @returns {Report}
 */
export function buildReport({
  commit,
  tablesVersion,
  seed,
  cache,
  reads,
  cells,
}) {
  if (cache !== 'cold' && cache !== 'warm') {
    throw new RangeError('cache must be cold or warm')
  }
  if (reads !== 'replica' && reads !== 'primary') {
    throw new RangeError('reads must be replica or primary')
  }
  return {
    commit,
    tablesVersion,
    seed,
    cache,
    reads,
    cells: [...cells].sort(
      (a, b) => compare(a.region, b.region) || compare(a.screen, b.screen),
    ),
  }
}

/** @param {Cell['first']} times */
function timing(times) {
  return times === null ? '-' : `${times.p50}/${times.p90}`
}

/** @param {Report} report */
export function renderTable(report) {
  const rows = report.cells.map(
    ({ region, screen, n, first, whole, firstD1, d1, r2 }) => {
      const columns = [
        region,
        screen,
        n,
        timing(first),
        timing(whole),
        firstD1 === null ? '-' : `${firstD1.serial}/${firstD1.total}`,
        d1 === null ? '-' : `${d1.serial}/${d1.total}/${d1.primary}`,
        r2 === null ? '-' : `${r2.serial}/${r2.total}`,
      ]
      return `| ${columns.join(' | ')} |`
    },
  )
  return [
    '| 地域 | 画面 | n | 最初の応答 p50/p90 | 動き全体 p50/p90 | 最初の応答 D1 直列/総数 | D1 直列/総数/主 | R2 直列/総数 |',
    '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |',
    ...rows,
  ].join('\n')
}
