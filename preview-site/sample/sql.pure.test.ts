import { expect, test } from 'vitest'
import { literal, rowsSql, runningOrder } from './sql'

test('PRV-AC8: Given values of a row, When they are written as SQL, Then a quote ends nothing and a kind that has no such form is refused', () => {
  expect([null, 0, -1.5, 'it’s', "it's", ''].map(literal)).toEqual([
    'NULL',
    '0',
    '-1.5',
    "'it’s'",
    "'it''s'",
    "''",
  ])
  for (const value of [undefined, true, new Uint8Array(1), {}])
    expect(() => literal(value)).toThrow()
})

test('PRV-AC8: Given more rows than a statement may hold, When they are written, Then each is in one statement and none is too long', () => {
  const rows = Array.from({ length: 30 }, (_, id) => ({
    id,
    words: 'あ'.repeat(5_000),
  }))
  const statements = rowsSql('notes', rows)
  expect(statements.length).toBeGreaterThan(1)
  for (const statement of statements) {
    expect(statement).toMatch(/^INSERT INTO "notes" \("id","words"\) VALUES \(/)
    // D1 refuses a statement over 100 KB, and a character here takes three bytes.
    expect(statement.length).toBeLessThan(100_000 / 3)
  }
  expect(statements.join().match(/\(\d+,/g)).toHaveLength(rows.length)
  expect(rowsSql('notes', [])).toEqual([])
})

test('PRV-AC8: Given the objects of a schema and its rows, When they are put in order, Then tables come first and triggers last', () => {
  const objects = [
    { type: 'trigger', sql: 'T' },
    { type: 'table', sql: 'A' },
    { type: 'index', sql: 'I' },
    { type: 'table', sql: 'B' },
  ]
  expect(runningOrder(objects, ['R'])).toEqual(['A', 'B', 'R', 'I', 'T'])
})
