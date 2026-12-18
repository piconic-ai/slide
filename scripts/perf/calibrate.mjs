import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { PRODUCTION } from './tables.mjs'

/**
 * @typedef {import('./report.mjs').Report} Report
 * @typedef {Record<string, number>} Medians
 * @typedef {{before: Medians, after: Medians, tolerance: number}} Production
 */

/**
 * @param {Omit<Report, 'reads'> & {reads: string}} report
 * @param {Production} production
 */
export function calibrate(report, production) {
  if (report.reads !== 'primary' && report.reads !== 'replica') {
    throw new RangeError('reads must be replica or primary')
  }
  const medians =
    report.reads === 'primary' ? production.before : production.after
  const regions = new Set(report.cells.map((cell) => cell.region))
  const rows = [...regions].map((region) => {
    const cells = report.cells.filter((cell) => cell.region === region)
    const share = cells.find((cell) => cell.screen === 'share')?.first?.p50
    const profile = cells.find((cell) => cell.screen === 'profile')?.first?.p50
    const reference = Object.hasOwn(medians, region) ? medians[region] : null
    if (share == null || profile == null) {
      const missing = [
        share == null && 'share',
        profile == null && 'profile',
      ].filter(Boolean)
      return {
        region,
        bench: null,
        production: reference,
        ratio: null,
        ok: false,
        reason: `Missing first.p50 for ${missing.join(', ')}`,
      }
    }
    const bench = (share + profile) / 2
    if (reference == null || reference <= 0) {
      return {
        region,
        bench,
        production: reference,
        ratio: null,
        ok: false,
        reason: 'Missing or invalid production median',
      }
    }
    const ratio = bench / reference - 1
    // Division and subtraction can put an exact boundary one ulp above it.
    return {
      region,
      bench,
      production: reference,
      ratio,
      ok: Math.abs(ratio) <= production.tolerance + Number.EPSILON,
    }
  })
  return { rows, ok: rows.length > 0 && rows.every((row) => row.ok) }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const report = JSON.parse(readFileSync(process.argv[2], 'utf8'))
  const { rows, ok } = calibrate(report, PRODUCTION)
  console.table(rows)
  console.log(ok ? '合格' : '不合格')
  if (!ok) process.exitCode = 1
}
