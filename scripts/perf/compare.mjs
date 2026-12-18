import { buildReport } from './report.mjs'
import { compareSignatures } from './signature.mjs'

/**
 * @typedef {import('./report.mjs').Report} Report
 * @typedef {Report['cells'][number]} Cell
 */

/** @param {Cell} cell */
function metrics({ region, screen, first, whole, firstD1, d1, r2 }) {
  if (!first || !whole || !firstD1 || !d1 || !r2) {
    throw new RangeError(`Missing measurements for ${region}/${screen}`)
  }
  return {
    'first.p50': first.p50,
    'first.p90': first.p90,
    'whole.p50': whole.p50,
    'whole.p90': whole.p90,
    'firstD1.serial': firstD1.serial,
    'd1.serial': d1.serial,
    'd1.primary': d1.primary,
    'r2.serial': r2.serial,
  }
}

/**
 * @param {number} before
 * @param {number} after
 * @param {number | null} noise
 * @returns {{before: number, after: number, change: number | null, verdict: 'same' | 'better' | 'worse'}}
 */
function compareMetric(before, after, noise) {
  const change = before === 0 ? null : after / before - 1
  // Allow for rounding at the inclusive noise boundary.
  const same =
    noise === null || change === null
      ? before === after
      : Math.abs(change) <= noise + Number.EPSILON
  return {
    before,
    after,
    change,
    verdict: same ? 'same' : after < before ? 'better' : 'worse',
  }
}

/**
 * @param {Report['signatures']} before
 * @param {Report['signatures']} after
 */
function requireMatchingSignatures(before, after) {
  const screens = new Set([...Object.keys(before), ...Object.keys(after)])
  for (const screen of screens) {
    if (!Object.hasOwn(before, screen) || !Object.hasOwn(after, screen))
      throw new RangeError(`Missing signature for ${screen}`)
    const match = compareSignatures(before[screen], after[screen])
    if (!match.ok)
      throw new RangeError(
        `Different signature for ${screen}: ${match.differences.join(', ')}`,
      )
  }
}

/**
 * @param {Report} before
 * @param {Report} after
 * @param {number} noise
 */
export function compareReports(before, after, noise) {
  if (before.cache !== after.cache)
    throw new RangeError('Different cache modes')
  if (before.reads !== after.reads) throw new RangeError('Different read modes')
  if (before.tablesVersion !== after.tablesVersion)
    throw new RangeError('Different tablesVersion')
  if (before.seed !== after.seed) throw new RangeError('Different seed')
  const left = buildReport(before).cells
  const right = buildReport(after).cells
  requireMatchingSignatures(before.signatures, after.signatures)
  if (left.length !== right.length) throw new RangeError('Different cell sets')
  return left.flatMap((cell, index) => {
    const { region, screen } = cell
    const other = right[index]
    if (region !== other.region || screen !== other.screen) {
      throw new RangeError('Different cell sets')
    }
    if (cell.n !== other.n)
      throw new RangeError(`Different n for ${region}/${screen}`)
    const start = metrics(cell)
    const end = metrics(other)
    const names = /** @type {(keyof typeof start)[]} */ (Object.keys(start))
    return names.map((metric) => ({
      region,
      screen,
      metric,
      ...compareMetric(
        start[metric],
        end[metric],
        metric.startsWith('first.') || metric.startsWith('whole.')
          ? noise
          : null,
      ),
    }))
  })
}

/** @param {ReturnType<typeof compareReports>} result */
export function renderComparison(result) {
  return [
    '| 地域 | 画面 | 指標 | 前 | 後 | 変化% | 判定 |',
    '| --- | --- | --- | ---: | ---: | ---: | --- |',
    ...result.map(
      ({ region, screen, metric, before, after, change, verdict }) => {
        const percent = change === null ? '-' : (change * 100).toFixed(1)
        return `| ${region} | ${screen} | ${metric} | ${before} | ${after} | ${percent} | ${verdict} |`
      },
    ),
  ].join('\n')
}
