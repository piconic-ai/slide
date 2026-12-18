import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { buildReport } from './report.mjs'
import { NOISE } from './tables.mjs'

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
 * @param {number} noise
 * @returns {{before: number, after: number, change: number | null, verdict: 'same' | 'better' | 'worse'}}
 */
function compareMetric(before, after, noise) {
  const change = before === 0 ? null : after / before - 1
  // Allow for rounding at the inclusive noise boundary.
  const same =
    change === null ? after === 0 : Math.abs(change) <= noise + Number.EPSILON
  return {
    before,
    after,
    change,
    verdict: same ? 'same' : after < before ? 'better' : 'worse',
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
  const left = buildReport(before).cells
  const right = buildReport(after).cells
  if (left.length !== right.length) throw new RangeError('Different cell sets')
  return left.flatMap((cell, index) => {
    const { region, screen } = cell
    const other = right[index]
    if (region !== other.region || screen !== other.screen) {
      throw new RangeError('Different cell sets')
    }
    const start = metrics(cell)
    const end = metrics(other)
    const names = /** @type {(keyof typeof start)[]} */ (Object.keys(start))
    return names.map((metric) => ({
      region,
      screen,
      metric,
      ...compareMetric(start[metric], end[metric], noise),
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

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const before = JSON.parse(readFileSync(process.argv[2], 'utf8'))
  const after = JSON.parse(readFileSync(process.argv[3], 'utf8'))
  console.log(renderComparison(compareReports(before, after, NOISE)))
}
