/**
 * @typedef {{ region: string, screen: string } & ReturnType<typeof import('./cells.mjs').summarizeCell>} Cell
 * @typedef {ReturnType<typeof import('./signature.mjs').signatureOf>} Signature
 * @typedef {{ commit: string, tablesVersion: string, seed: string, cache: 'cold' | 'warm', reads: 'replica' | 'primary', signatures: Record<string, Signature>, cells: readonly Cell[] }} Report
 */

/** @param {Signature} value */
function validSignature(value) {
  return (
    value != null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Number.isInteger(value.status) &&
    (value.title === null || typeof value.title === 'string') &&
    Array.isArray(value.headings) &&
    value.headings.every((heading) => typeof heading === 'string') &&
    Number.isSafeInteger(value.links) &&
    value.links >= 0 &&
    Number.isSafeInteger(value.resources) &&
    value.resources >= 0
  )
}

/** @param {Pick<Report, 'signatures' | 'cells'>} input */
function checkSignatures({ signatures, cells }) {
  if (
    !signatures ||
    typeof signatures !== 'object' ||
    Array.isArray(signatures)
  )
    throw new RangeError('Expected signatures by screen')
  for (const { screen } of cells) {
    if (!Object.hasOwn(signatures, screen))
      throw new RangeError(`Missing signature for ${screen}`)
  }
  for (const [screen, signature] of Object.entries(signatures)) {
    if (!validSignature(signature))
      throw new RangeError(`Invalid signature for ${screen}`)
  }
}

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
  signatures,
  cells,
}) {
  if (cache !== 'cold' && cache !== 'warm') {
    throw new RangeError('cache must be cold or warm')
  }
  if (reads !== 'replica' && reads !== 'primary') {
    throw new RangeError('reads must be replica or primary')
  }
  checkSignatures({ signatures, cells })
  return {
    commit,
    tablesVersion,
    seed,
    cache,
    reads,
    signatures,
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
