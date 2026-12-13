import { expect, test } from 'vitest'
import { ownerSessionSql } from './owner-cookie.mjs'
import {
  CHUNK_LIMIT_BYTES,
  chunkSql,
  packStatements,
  splitStatements,
} from './sql-chunks.mjs'

test.each([
  ['', []],
  [' ; /* ; */ ; -- ;\n ', []],
  [' SELECT 1 ', ['SELECT 1']],
  [' SELECT 1 ;; SELECT 2;', ['SELECT 1', 'SELECT 2']],
])(
  'CFC-AC5: Given %j, When split, Then only nonempty statements remain',
  (sql, expected) => {
    expect(splitStatements(sql)).toEqual(expected)
  },
)

test.each(["'a'';b'", '"a"";b"', '`a``;b`', '[a;b]', '-- ;\n1', '/* ; */ 1'])(
  'CFC-AC5: Given SELECT %s, When split, Then its internal semicolon is preserved',
  (expression) => {
    const statement = 'SELECT ' + expression
    expect(splitStatements(statement + '; SELECT 2')).toEqual([
      statement,
      'SELECT 2',
    ])
  },
)

test.each([
  ["'", 'string'],
  ['"', 'double-quoted identifier'],
  ['`', 'backtick identifier'],
  ['[', 'bracket identifier'],
  ['/*', 'block comment'],
])(
  'CFC-AC5: Given an unclosed %s, When split, Then the error identifies the construct',
  (opener, kind) =>
    expect(() => splitStatements('SELECT ' + opener)).toThrow(
      new Error('unterminated ' + kind),
    ),
)

test.each([
  'CREATE TRIGGER',
  'create /* ; */ TeMp trigger',
  '-- prefix\nCREATE TEMPORARY TRIGGER',
])('CFC-AC5: Given %s, When split, Then the trigger is rejected', (prefix) =>
  expect(() =>
    splitStatements(prefix + ' t AFTER INSERT ON x BEGIN SELECT 1; END;'),
  ).toThrow(new Error('CREATE TRIGGER is not supported')),
)

test('CFC-AC5: Given non-string SQL, When split, Then a type error is raised', () => {
  expect(() => splitStatements(null)).toThrow(TypeError)
})

test('CFC-AC5: Given Japanese text and an emoji, When packed at the boundary, Then one byte changes the chunk count', () => {
  const statements = ["SELECT '日😀'", 'SELECT 2']
  const combined = statements.join(';\n') + ';'
  expect(packStatements(statements, 27)).toEqual([combined])
  expect(packStatements(statements, 26)).toEqual(statements.map((s) => s + ';'))
  expect(() => packStatements(['SELECT 1', statements[0]], 16)).toThrow(
    /statement 1 requires 17 bytes/,
  )
  expect(packStatements([], 1)).toEqual([])
})

test.each([0, -1, 1.5, Infinity, NaN, '1'])(
  'CFC-AC5: Given limit %s, When packing, Then a range error is raised',
  (limit) => {
    expect(() => packStatements([], limit)).toThrow(RangeError)
  },
)

test('CFC-AC5: Given owner session SQL, When chunked and split again, Then all four statements retain their order', () => {
  const sql = ownerSessionSql({
    userId: '1',
    email: 'a@b.test',
    name: 'n',
    token: 'abcdefghijklmnop',
    now: 1700000000000,
  })
  const statements = splitStatements(sql)
  expect(statements).toHaveLength(4)
  const chunks = chunkSql(
    sql,
    Math.max(...statements.map((s) => Buffer.byteLength(s) + 1)),
  )
  expect(chunks.length).toBeGreaterThan(1)
  expect(splitStatements(chunks.join('\n'))).toEqual(statements)
  expect(CHUNK_LIMIT_BYTES).toBe(90_000)
  expect(chunkSql(sql)).toEqual([sql])
})

test('CFC-AC5: Given a trailing line comment, When chunked, Then the appended terminator separates the statements', () => {
  const sql = 'SELECT 1 -- ;\n; SELECT 2'
  expect(splitStatements(chunkSql(sql)[0])).toEqual(['SELECT 1', 'SELECT 2'])
})
