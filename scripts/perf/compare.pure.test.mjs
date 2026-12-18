import { describe, expect, it } from 'vitest'
import { compareReports, renderComparison } from './compare.mjs'
import { buildReport } from './report.mjs'
import { signatureOf } from './signature.mjs'
import { NOISE } from './tables.mjs'

const cell = {
  region: 'JP',
  screen: 'share',
  n: 2,
  first: { p50: 100, p90: 200 },
  whole: { p50: 300, p90: 400 },
  firstD1: { serial: 2, total: 3, primary: 1 },
  d1: { serial: 4, total: 6, primary: 0 },
  r2: { serial: 0, total: 2 },
}
const share = signatureOf({
  status: 200,
  html: '<title>Slide</title>',
  url: 'https://example.com/',
})
const before = buildReport({
  commit: 'abc',
  tablesVersion: 'v1',
  seed: 'sample',
  cache: 'warm',
  reads: 'primary',
  signatures: { share },
  cells: [cell],
})
const after = buildReport({
  ...before,
  commit: 'def',
  cells: [
    {
      ...cell,
      first: { p50: 110, p90: 180 },
      whole: { p50: 240, p90: 500 },
      firstD1: { ...cell.firstD1, serial: 1 },
      d1: { ...cell.d1, serial: 5, primary: 1 },
    },
  ],
})

describe('compareReports', () => {
  it('PERF-AC6/8: Given changed content, When compared, Then the error names the screen and differing fields', () => {
    const signatures = { share: { ...share, title: null, links: 1 } }
    const compare = () =>
      compareReports(before, { ...after, signatures }, NOISE)
    expect(compare).toThrow(RangeError)
    expect(compare).toThrow(/share.*title.*links/)
  })

  it.each(['seed', 'tablesVersion'])(
    'PERF-AC8: Given different %s values, When compared, Then a RangeError is thrown',
    (key) => {
      expect(() =>
        compareReports(before, { ...after, [key]: 'different' }, NOISE),
      ).toThrow(RangeError)
    },
  )

  it('PERF-AC8: Given a different n for one cell, When compared, Then a RangeError is thrown', () => {
    const cells = [{ ...cell, n: cell.n + 1 }]
    expect(() => compareReports(before, { ...after, cells }, NOISE)).toThrow(
      RangeError,
    )
  })

  it('PERF-AC8: Given one fewer trip and a timing change within noise, When compared, Then only trips improve', () => {
    const sample = (/** @type {number} */ value) => {
      const trips = { serial: value, primary: value, total: value }
      const times = { p50: value, p90: value }
      return {
        ...before,
        cells: [
          {
            ...cell,
            first: times,
            whole: times,
            firstD1: trips,
            d1: trips,
            r2: trips,
          },
        ],
      }
    }
    const rows = compareReports(sample(20), sample(19), NOISE)
    expect(
      Object.fromEntries(rows.map((row) => [row.metric, row.verdict])),
    ).toEqual({
      'first.p50': 'same',
      'first.p90': 'same',
      'whole.p50': 'same',
      'whole.p90': 'same',
      'firstD1.serial': 'better',
      'd1.serial': 'better',
      'd1.primary': 'better',
      'r2.serial': 'better',
    })
  })

  it('PERF-AC8: Given changes at and beyond the noise boundary, When compared, Then only changes beyond it count', () => {
    const rows = compareReports(before, after, NOISE)
    expect(
      rows.map(({ metric, before, after, verdict }) => [
        metric,
        before,
        after,
        verdict,
      ]),
    ).toEqual([
      ['first.p50', 100, 110, 'same'],
      ['first.p90', 200, 180, 'same'],
      ['whole.p50', 300, 240, 'better'],
      ['whole.p90', 400, 500, 'worse'],
      ['firstD1.serial', 2, 1, 'better'],
      ['d1.serial', 4, 5, 'worse'],
      ['d1.primary', 0, 1, 'worse'],
      ['r2.serial', 0, 0, 'same'],
    ])
    expect(rows[2].change).toBeCloseTo(-0.2)
    expect(rows[3].change).toBeCloseTo(0.25)
    expect(rows[6].change).toBeNull()
    expect(rows[7].change).toBeNull()
  })

  it('PERF-AC8: Given reordered cells, When compared, Then each region and screen matches its own baseline', () => {
    const cells = [cell, { ...cell, region: 'US', first: { p50: 50, p90: 80 } }]
    const rows = compareReports(
      { ...before, cells },
      { ...after, cells: [...cells].reverse() },
      NOISE,
    )
    expect(rows).toHaveLength(16)
    expect(rows.every((row) => row.verdict === 'same')).toBe(true)
  })

  it('PERF-AC8: Given different cache modes, When compared, Then a RangeError is thrown', () => {
    expect(() =>
      compareReports(before, { ...after, cache: 'cold' }, NOISE),
    ).toThrow(RangeError)
  })

  it('PERF-AC8: Given different read modes, When compared, Then a RangeError is thrown', () => {
    expect(() =>
      compareReports(before, { ...after, reads: 'replica' }, NOISE),
    ).toThrow(RangeError)
  })

  it('PERF-AC8: Given different cell sets, When compared, Then missing and replaced cells raise RangeError', () => {
    for (const cells of [
      [],
      [{ ...cell, region: 'US' }],
      [{ ...cell, screen: 'profile' }],
    ]) {
      expect(() => compareReports(before, { ...after, cells }, NOISE)).toThrow(
        RangeError,
      )
    }
  })

  it('PERF-AC8: Given a cell without measurements, When compared, Then a RangeError is thrown', () => {
    const empty = {
      ...cell,
      n: 0,
      first: null,
      whole: null,
      firstD1: null,
      d1: null,
      r2: null,
    }
    expect(() =>
      compareReports(
        { ...before, cells: [empty] },
        { ...after, cells: [empty] },
        NOISE,
      ),
    ).toThrow(RangeError)
  })
})

it('PERF-AC8: Given a zero baseline and a decrease, When rendered, Then Markdown shows a dash and a signed percentage', () => {
  const table = renderComparison(compareReports(before, after, NOISE))
  expect(table).toContain('| 地域 | 画面 | 指標 | 前 | 後 | 変化% | 判定 |')
  expect(table).toContain(
    '| JP | share | whole.p50 | 300 | 240 | -20.0 | better |',
  )
  expect(table).toContain('| JP | share | d1.primary | 0 | 1 | - | worse |')
})
