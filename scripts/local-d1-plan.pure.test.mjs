import { expect, test, vi } from 'vitest'
import {
  databaseIdOf,
  migrationsArguments,
  rawArguments,
  runChunks,
  stateDirectoryOf,
} from './local-d1-plan.mjs'

const databaseId = '8461532c-0fca-4eea-9513-d0ff800c0385'
const database = { type: 'd1', name: 'slide', id: databaseId }

test('CFC-AC5: Given resolved settings, When a database is selected, Then its id is returned', () => {
  expect(
    databaseIdOf({ accountId: 'account', worker: { env: { DB: database } } }),
  ).toBe(databaseId)
  expect(
    databaseIdOf({ worker: { env: { CUSTOM: database } } }, 'CUSTOM'),
  ).toBe(databaseId)
})

test.each([
  {},
  { worker: {} },
  { worker: { env: {} } },
  { worker: { env: { CUSTOM: { ...database, type: 'r2' } } } },
  { worker: { env: { CUSTOM: { ...database, id: '' } } } },
])(
  'CFC-AC5: Given invalid settings %j, When selecting a database, Then the error names the binding',
  (config) => expect(() => databaseIdOf(config, 'CUSTOM')).toThrow(/CUSTOM/),
)

const input = { databaseId, persistTo: 'local state', chunk: "SELECT 'a b';" }

test('CFC-AC5: Given valid inputs, When building arguments, Then the local path and SQL each occupy one argument', () => {
  expect(rawArguments(input)).toEqual([
    'd1',
    'raw',
    databaseId,
    '--local',
    '--persist-to',
    input.persistTo,
    `--sql=${input.chunk}`,
  ])
})

test.each([
  [['/state', '/env'], '/state'],
  [[undefined, '/env'], '/env'],
  [['', '/env'], '/env'],
  [['  ', '/env'], '/env'],
])(
  'CFC-AC5: Given candidates %j, When choosing the state directory, Then %s is used',
  (candidates, expected) =>
    expect(stateDirectoryOf(...candidates)).toBe(expected),
)

test.each([[[]], [[undefined, undefined]], [['', '  ']]])(
  'CFC-AC5: Given no usable directory %j, When choosing the state directory, Then it stops and says how to pass one',
  (candidates) =>
    expect(() => stateDirectoryOf(...candidates)).toThrow(/SLIDE_PERSIST_TO/),
)

test.each([
  ['databaseId', 'slide'],
  ['persistTo', ''],
  ['chunk', ''],
])(
  'CFC-AC5: Given invalid %s, When building arguments, Then the input is rejected',
  (field, value) =>
    expect(() => rawArguments({ ...input, [field]: value })).toThrow(field),
)

test('CFC-AC5: Given three chunks, When the second fails, Then execution stops and reports its position and cause', () => {
  const cause = new Error('SQL error')
  const run = vi.fn((chunk) => {
    if (chunk === 'second') throw cause
  })
  expect(() => runChunks(['first', 'second', 'third'], run)).toThrow(
    expect.objectContaining({
      message: 'chunk 2 of 3 failed: SQL error',
      cause,
    }),
  )
  expect(run.mock.calls).toEqual([
    ['first', 0],
    ['second', 1],
  ])
})

test('CFC-AC5: Given no chunks, When executed, Then nothing runs', () => {
  const run = vi.fn()
  runChunks([], run)
  expect(run).not.toHaveBeenCalled()
})

test('CFC-AC6: Given a valid local target, When building migration arguments, Then the database and state directory are passed to cf', () => {
  expect(migrationsArguments(input)).toEqual([
    'd1',
    'migrations',
    'apply',
    databaseId,
    '--local',
    '--persist-to',
    input.persistTo,
  ])
})

test.each([
  ['databaseId', 'slide'],
  ['persistTo', '   '],
])(
  'CFC-AC6: Given invalid %s, When building migration arguments, Then the input is rejected',
  (field, value) =>
    expect(() => migrationsArguments({ ...input, [field]: value })).toThrow(
      field,
    ),
)
