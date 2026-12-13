import { describe, expect, it } from 'vitest'
import { ADDRESS_COLUMNS } from '../src/privacy/email-exposure'
import {
  dumpSql,
  insertStatement,
  quoteIdentifier,
  schemaObjectsToTake,
  sqlLiteral,
  leftOver,
  mayWriteTo,
  parseArgs,
  tablesToLeave,
  tablesToTake,
  unsupportedObjects,
} from './db-export-plan.mjs'

const columns = [
  { table: 'users', column: 'email', kind: 'subscriber' },
  { table: 'users', column: 'email_verified', kind: 'not-an-address' },
  { table: 'invites', column: 'email', kind: 'subscriber' },
  { table: 'decks', column: 'hidden_by', kind: 'operator' },
  { table: 'requests', column: 'address_hash', kind: 'keyed-hash' },
]

describe('F43-AC14: the tables a copy leaves out', () => {
  it('Given the columns, Then the left-out tables are those with a subscriber column, once each and sorted', () => {
    expect(tablesToLeave(columns)).toEqual(['invites', 'users'])
  })

  it('Given a table with only operator, keyed-hash and non-address columns, Then it is taken', () => {
    expect(
      tablesToTake(
        ['users', 'decks', 'requests', 'invites', 'accounts'],
        columns,
      ),
    ).toEqual(['accounts', 'decks', 'requests'])
  })

  it('Given a subscriber column added to a table, Then the table is left out too', () => {
    const added = [
      ...columns,
      { table: 'decks', column: 'contact_email', kind: 'subscriber' },
    ]
    expect(tablesToTake(['decks', 'accounts'], added)).toEqual(['accounts'])
  })

  it('Given no columns and no tables, Then nothing is left out and nothing is taken', () => {
    expect(tablesToLeave([])).toEqual([])
    expect(tablesToTake([], [])).toEqual([])
  })

  it('Given the real declaration, Then the three tables of the spec and the sign-in codes are left out', () => {
    expect(tablesToLeave(ADDRESS_COLUMNS)).toEqual([
      'auth_user',
      'auth_verification',
      'invited_emails',
      'mail_outbox',
    ])
  })
})

describe('F43-AC14: parseArgs', () => {
  it('Given an output, Then it is an export of the local database with no state directory named', () => {
    expect(parseArgs(['--output', 'copy.sql'])).toEqual({
      kind: 'export',
      persistTo: null,
      output: 'copy.sql',
    })
  })

  it('Given a state directory, Then it is used', () => {
    expect(parseArgs(['--persist-to', 'state', '--output', 'c.sql'])).toEqual({
      kind: 'export',
      persistTo: 'state',
      output: 'c.sql',
    })
  })

  it('Given --list, Then it lists', () => {
    expect(parseArgs(['--list'])).toEqual({ kind: 'list', persistTo: null })
  })

  it('Given the old database option, Then it is refused as unknown', () => {
    expect(parseArgs(['--database', 'slide', '--output', 'c.sql']).kind).toBe(
      'error',
    )
  })

  it.each([
    ['--remote', ['--remote', '--output', 'c.sql']],
    ['--remote after', ['--output', 'c.sql', '--remote']],
    ['--remote=true', ['--output', 'c.sql', '--remote=true']],
    ['--remote with --list', ['--list', '--remote']],
  ])('Given %s, Then it is refused by name', (_label, argv) => {
    const parsed = parseArgs(argv)
    expect(parsed.kind).toBe('error')
    expect(parsed.message).toContain('--remote is not accepted')
  })

  it.each([
    ['nothing', []],
    ['no output', ['--persist-to', 'state']],
    ['an output without a value', ['--output']],
    ['an output that is an option', ['--output', '--list']],
    ['an empty output', ['--output', '']],
    ['an unknown option', ['--output', 'c.sql', '--env', 'production']],
    ['a loose word', ['copy.sql']],
    ['--list with --output', ['--list', '--output', 'c.sql']],
  ])('Given %s, Then it is an error with the usage', (_label, argv) => {
    const parsed = parseArgs(argv)
    expect(parsed.kind).toBe('error')
    expect(parsed.message).toContain('Usage')
  })
})

describe('F43-AC14: mayWriteTo', () => {
  it.each([
    ['/repo', '/home/me/copies/c.sql', true],
    ['/repo', '/repo/.cloudflare/state/x.sql', true],
    ['/repo', '/repo/c.sql', false],
    ['/repo', '/repo/docs/c.sql', false],
    ['/repo', '/repo/..copies/c.sql', false],
    ['/repo', '/repo/.cloudflare-other/c.sql', false],
    ['/repo', '/repository/c.sql', true],
    ['/repo', '/repo/../elsewhere/c.sql', true],
    ['/repo', '/repo', false],
  ])(
    'F43-AC14: Given repository %s, When writing %s, Then permission is %s',
    (root, output, ok) => {
      expect(mayWriteTo(root, output)).toBe(ok)
    },
  )
})

describe('F43-AC14: leftOver', () => {
  const leave = ['users', 'invites']
  it('Given a copy of other tables, Then nothing is left over', () => {
    expect(
      leftOver(
        'CREATE TABLE "accounts" (id);\nINSERT INTO "accounts" VALUES (1);\nCREATE INDEX x ON accounts(id);',
        leave,
      ),
    ).toEqual([])
  })

  it.each([
    ['a table', 'CREATE TABLE "users" (id);'],
    ['a table unquoted', 'CREATE TABLE users (id);'],
    ['a table if not exists', 'CREATE TABLE IF NOT EXISTS `users` (id);'],
    ['rows', 'INSERT INTO "users" VALUES (1);'],
    ['an index', 'CREATE INDEX i ON "users"(id);'],
    ['lower case', 'insert into users values (1);'],
  ])(
    'Given a copy with %s of a left-out table, Then it is named',
    (_label, sql) => {
      expect(leftOver(sql, leave)).toEqual(['users'])
    },
  )

  it('Given a table whose name only starts like a left-out one, Then it is not one', () => {
    expect(leftOver('INSERT INTO "users_old" VALUES (1);', leave)).toEqual([])
  })

  it('Given a row whose text reads like an insert into a left-out table, Then it errs towards the copy being thrown away', () => {
    expect(
      leftOver(`INSERT INTO "notes" VALUES ('INSERT INTO users (id)');`, leave),
    ).toEqual(['users'])
  })
})

it.each([
  [null, 'NULL'],
  [0, '0'],
  [-1, '-1'],
  [1.5, '1.5'],
  [1e21, '1e+21'],
  [1e-7, '1e-7'],
  ['', "''"],
  ["it's", "'it''s'"],
  ["'''", "'".repeat(8)],
  ...['\n\r\n', '\\', '; -- /* */', '日本語🙂', 'x'.repeat(100000)].map(
    (text) => [text, "'" + text + "'"],
  ),
])(
  'F43-AC14: Given supported value %#, When serialized, Then its SQL literal preserves it',
  (value, expected) => {
    expect(sqlLiteral(value)).toBe(expected)
  },
)

it.each([
  [2 ** 53, /unsafe integer/i],
  [NaN, /number/i],
  [Infinity, /number/i],
  ['a\0b', /NUL/],
  [[1, 2], /array/i],
  [{}, /object/i],
  [true, /boolean/i],
  [undefined, /undefined/i],
  [1n, /bigint/i],
])(
  'F43-AC14: Given unsupported value %#, When serialized, Then the error identifies the problem',
  (value, error) => {
    expect(() => sqlLiteral(value)).toThrow(error)
  },
)

it.each([
  ['plain', '"plain"'],
  ['a"b', '"a""b"'],
  ['order', '"order"'],
])(
  'F43-AC14: Given identifier %s, When quoted, Then it is delimited',
  (name, expected) => {
    expect(quoteIdentifier(name)).toBe(expected)
  },
)

it.each(['', 'a\0b'])(
  'F43-AC14: Given invalid identifier %#, When quoted, Then it is refused',
  (name) => {
    expect(() => quoteIdentifier(name)).toThrow()
  },
)

it('F43-AC14: Given invalid row widths, When building inserts, Then they are refused', () => {
  expect(() => insertStatement('t', [], [])).toThrow()
  expect(() => insertStatement('t', ['c'], [])).toThrow()
})

it('F43-AC14: Given a mixed row, When building an insert, Then columns and values correspond', () => {
  expect(insertStatement('t', ['a', 'b', 'c'], [null, 1, "it's"])).toBe(
    `INSERT INTO "t" ("a","b","c") VALUES (NULL,1,'it''s');`,
  )
})

it('F43-AC14: Given mixed schema objects, When selected, Then eligible objects retain their order', () => {
  const object = (type, name, tbl_name = 't', sql = 'definition') => ({
    type,
    name,
    tbl_name,
    sql,
  })
  const kept = [
    object('index', 'z'),
    object('table', 't'),
    object('index', 'a'),
    object('trigger', 'tr'),
  ]
  const omitted = ['index', 'table', 'trigger'].map((type) =>
    object(type, type, 'left_out'),
  )
  expect(
    schemaObjectsToTake(
      [
        ...kept,
        ...omitted,
        object('index', 'automatic', 't', null),
        object('index', 'empty', 't', ''),
        object('table', 'sqlite_internal'),
        object('trigger', '_cf_internal'),
        object('view', 'v', 'v'),
        object('other', 'unknown'),
      ],
      ['t', 'v'],
    ),
  ).toEqual(kept)
})

it('F43-AC14: Given schema and ordered rows, When dumped, Then definitions surround the inserts in restore order', () => {
  const objects = [
    {
      type: 'trigger',
      sql: 'CREATE TRIGGER tr AFTER INSERT ON a BEGIN SELECT 1; END;',
    },
    { type: 'table', sql: 'CREATE TABLE b (x)' },
    { type: 'index', sql: 'CREATE INDEX i ON a(x);' },
    { type: 'table', sql: 'CREATE TABLE a (x);' },
  ]
  const tables = [
    { name: 'a', columns: ['x'], rows: [[2], [1]] },
    { name: 'b', columns: ['x'], rows: [[3]] },
  ]
  expect(dumpSql({ objects, tables })).toBe(
    [
      'PRAGMA foreign_keys=OFF;',
      'CREATE TABLE b (x);',
      'CREATE TABLE a (x);',
      'INSERT INTO "a" ("x") VALUES (2);',
      'INSERT INTO "a" ("x") VALUES (1);',
      'INSERT INTO "b" ("x") VALUES (3);',
      'CREATE INDEX i ON a(x);',
      'CREATE TRIGGER tr AFTER INSERT ON a BEGIN SELECT 1; END;',
      '',
    ].join('\n'),
  )
})

it('F43-AC14: Given an empty database, When dumped, Then only the pragma is written', () => {
  expect(dumpSql({ objects: [], tables: [] })).toBe(
    'PRAGMA foreign_keys=OFF;\n',
  )
})

it.each([
  [
    'a view',
    [
      {
        type: 'view',
        name: 'v',
        tbl_name: 'v',
        sql: 'CREATE VIEW v AS SELECT 1',
      },
    ],
    ['v'],
  ],
  [
    'a virtual table',
    [
      {
        type: 'table',
        name: 'f',
        tbl_name: 'f',
        sql: 'create virtual table f using fts5(x)',
      },
    ],
    ['f'],
  ],
  [
    'a plain table that mentions the words',
    [
      {
        type: 'table',
        name: 't',
        tbl_name: 't',
        sql: 'CREATE TABLE t (view_count, virtual_x)',
      },
    ],
    [],
  ],
  ['no sql', [{ type: 'table', name: 'auto', tbl_name: 't', sql: null }], []],
  ['nothing', [], []],
])(
  'F43-AC14: Given %s, When checked for what a copy cannot write, Then %j is named',
  (_label, objects, expected) => {
    expect(unsupportedObjects(objects)).toEqual(expected)
  },
)

it.each([
  [0.1, '0.1'],
  [-3, '-3'],
  [2 ** 53 - 1, '9007199254740991'],
])(
  'F43-AC14: Given the number %s, When written, Then it is %s',
  (value, literal) => {
    expect(sqlLiteral(value)).toBe(literal)
  },
)
