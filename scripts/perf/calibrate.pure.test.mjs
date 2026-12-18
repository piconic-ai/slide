import { describe, expect, it } from 'vitest'
import { calibrate } from './calibrate.mjs'
import { buildReport } from './report.mjs'
import { signatureOf } from './signature.mjs'
import { PRODUCTION } from './tables.mjs'

const production = {
  before: { JP: 1000 },
  after: { JP: 500 },
  tolerance: PRODUCTION.tolerance,
}

/**
 * @param {string} screen
 * @param {number} p50
 */
function cell(screen, p50) {
  const trips = { serial: 1, total: 1, primary: 1 }
  return {
    region: 'JP',
    screen,
    n: 1,
    first: { p50, p90: 2000 },
    whole: { p50: 2200, p90: 2500 },
    firstD1: trips,
    d1: trips,
    r2: trips,
  }
}

/** @param {import('./report.mjs').Report['cells']} cells */
function report(cells) {
  const signature = signatureOf({
    status: 200,
    html: '',
    url: 'https://example.com/',
  })
  return buildReport({
    commit: 'abc',
    tablesVersion: 'v1',
    seed: 'sample',
    cache: 'warm',
    reads: 'primary',
    signatures: Object.fromEntries(
      cells.map(({ screen }) => [screen, signature]),
    ),
    cells,
  })
}

describe('calibrate', () => {
  it.each(['primary', 'replica'])(
    'PERF-AC11: Given a production region without cells, When calibrated for %s, Then the missing region fails the report',
    (reads) => {
      const value = reads === 'primary' ? 1000 : 500
      const input = report([cell('share', value), cell('profile', value)])
      expect(
        calibrate(
          { ...input, reads },
          {
            ...production,
            before: { ...production.before, US: 900 },
            after: { ...production.after, EU: 450 },
          },
        ),
      ).toMatchObject({
        ok: false,
        rows: [
          { region: 'JP', ok: true },
          {
            region: reads === 'primary' ? 'US' : 'EU',
            ok: false,
            reason: 'no cells',
          },
        ],
      })
    },
  )

  it.each([
    [699, false],
    [700, true],
    [701, true],
    [1299, true],
    [1300, true],
    [1301, false],
  ])(
    'PERF-AC11: Given a production median of 1000, When the bench is %i, Then the inclusive 30%% check returns %s',
    (value, ok) => {
      const input = report([cell('share', value), cell('profile', value)])
      const result = calibrate(input, production)
      expect(result.ok).toBe(ok)
      expect(result.rows[0].ok).toBe(ok)
    },
  )

  it('PERF-AC11: Given different screen medians, When reads switch to replica, Then the same average is compared with the after median', () => {
    const input = report([
      cell('share', 300),
      cell('profile', 700),
      cell('file', 2000),
    ])
    expect(calibrate(input, production)).toEqual({
      rows: [
        { region: 'JP', bench: 500, production: 1000, ratio: -0.5, ok: false },
      ],
      ok: false,
    })
    expect(calibrate({ ...input, reads: 'replica' }, production)).toEqual({
      rows: [{ region: 'JP', bench: 500, production: 500, ratio: 0, ok: true }],
      ok: true,
    })
  })

  it.each(['share', 'profile'])(
    'PERF-AC11: Given only %s in one region, When calibrated, Then the missing screen fails the whole report',
    (screen) => {
      const input = report([
        cell('share', 1000),
        cell('profile', 1000),
        { ...cell(screen, 1000), region: 'US' },
      ])
      const result = calibrate(input, {
        ...production,
        before: { JP: 1000, US: 1000 },
      })
      expect(result.ok).toBe(false)
      expect(result.rows[0].ok).toBe(true)
      expect(result.rows[1]).toMatchObject({
        region: 'US',
        ok: false,
        reason: expect.stringContaining(
          screen === 'share' ? 'profile' : 'share',
        ),
      })
    },
  )

  it('PERF-AC11: Given no production median, When calibrated, Then the region fails with a reason', () => {
    const input = report([cell('share', 1000), cell('profile', 1000)])
    expect(calibrate(input, { ...production, before: {} })).toMatchObject({
      ok: false,
      rows: [
        {
          region: 'JP',
          ok: false,
          reason: expect.stringContaining('production'),
        },
      ],
    })
  })

  it('PERF-AC11: Given invalid reads, When calibrated, Then a RangeError is thrown', () => {
    expect(() =>
      calibrate({ ...report([]), reads: 'auto' }, production),
    ).toThrow(RangeError)
  })
})
