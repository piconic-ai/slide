import { describe, expect, it } from 'vitest'
import { buildReport, renderTable } from './report.mjs'
import { signatureOf } from './signature.mjs'

const x = signatureOf({
  status: 200,
  html: '<h1>Slide</h1>',
  url: 'https://example.com/',
})
const metadata = /** @type {const} */ ({
  commit: 'abc123',
  tablesVersion: 'v1',
  seed: 'sample',
  cache: 'cold',
  reads: 'replica',
  signatures: { x },
})
const cell = {
  region: 'a',
  screen: 'x',
  n: 2,
  first: { p50: 10, p90: 30 },
  whole: { p50: 40, p90: 80 },
  firstD1: { serial: 0.5, total: 1, primary: 0 },
  d1: { serial: 1, total: 2.5, primary: 0 },
  r2: { serial: 2, total: 3 },
}

describe('buildReport', () => {
  it('PERF-AC4/6: Given missing or malformed signatures, When building a report, Then a RangeError is thrown', () => {
    for (const signatures of [
      undefined,
      null,
      [],
      {},
      { x: null },
      { x: { ...x, headings: [1] } },
      { x: { ...x, links: '0' } },
      { x: { ...x, title: 42 } },
      { x: { ...x, status: null } },
      { x: { ...x, resources: -1 } },
    ]) {
      expect(() =>
        buildReport({
          ...metadata,
          signatures: /** @type {any} */ (signatures),
          cells: [cell],
        }),
      ).toThrow(RangeError)
    }
  })

  it('PERF-AC4: Given unordered cells, When serialized, Then metadata survives and cells are ordered by region then screen without changing the input', () => {
    const ay = { ...cell, screen: 'y' }
    const bx = { ...cell, region: 'b' }
    const cells = Object.freeze([bx, ay, cell])
    const signatures = { x, y: x }
    const report = buildReport({ ...metadata, signatures, cells })
    expect(JSON.parse(JSON.stringify(report))).toEqual({
      ...metadata,
      signatures,
      cells: [cell, ay, bx],
    })
  })

  it('PERF-AC4: Given primary reads, When building a report, Then the read mode is preserved', () => {
    expect(
      buildReport({ ...metadata, reads: 'primary', cells: [] }).reads,
    ).toBe('primary')
  })

  it('PERF-AC4: Given an unknown read mode, When building a report, Then a RangeError is thrown', () => {
    expect(() =>
      buildReport({ ...metadata, reads: 'auto', cells: [] }),
    ).toThrow(RangeError)
  })

  it('PERF-AC4: Given an unknown cache mode, When building a report, Then a RangeError is thrown', () => {
    expect(() => buildReport({ ...metadata, cache: 'hot', cells: [] })).toThrow(
      RangeError,
    )
  })
})

describe('renderTable', () => {
  it('PERF-AC4: Given a measured cell and an empty cell, When rendered, Then nulls appear as dashes and zeros stay visible', () => {
    const empty = {
      region: 'b',
      screen: 'x',
      n: 0,
      first: null,
      whole: null,
      firstD1: null,
      d1: null,
      r2: null,
    }
    const report = buildReport({
      ...metadata,
      cache: 'warm',
      cells: [empty, cell],
    })
    expect(renderTable(report)).toBe(
      [
        '| 地域 | 画面 | n | 最初の応答 p50/p90 | 動き全体 p50/p90 | 最初の応答 D1 直列/総数 | D1 直列/総数/主 | R2 直列/総数 |',
        '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |',
        '| a | x | 2 | 10/30 | 40/80 | 0.5/1 | 1/2.5/0 | 2/3 |',
        '| b | x | 0 | - | - | - | - | - |',
      ].join('\n'),
    )
  })
})
