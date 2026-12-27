import { sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import { accounts, stickyNotes } from './schema'
import { applyMigrations } from './test-migrations'

const platform = await getPlatformProxy<Env>({ persist: false })
const database = platform.env.DB
const db = drizzle(database)

const BEFORE = '0086_authorship_checks.sql'
const STICKY = '0087_sticky_notes.sql'

const existingState = async () => ({
  schema: await db.all(sql`SELECT type, name, tbl_name, sql FROM sqlite_master
    WHERE tbl_name <> 'sticky_notes' ORDER BY type, name`),
  accounts: await db.select().from(accounts),
})
let before: Awaited<ReturnType<typeof existingState>>

const deckNote = {
  id: 'n1',
  user_id: 'reader',
  target_kind: 'deck',
  deck_id: 'talk',
  external_url: null,
  page: 3,
  note: 'look at the figure',
  color: 'yellow',
  slide_title: 'Talk',
  author_handle: 'bob',
  slide_slug: 'talk',
  created_at: 10,
  updated_at: 10,
} as const

const externalNote = {
  ...deckNote,
  id: 'n2',
  target_kind: 'external',
  deck_id: null,
  external_url: 'https://example.com/slides',
  page: null,
  slide_slug: null,
} as const

/** Into the table as these migrations have it, which later ones add to. */
const insert = (row: Record<string, unknown>) =>
  db.run(
    sql`INSERT INTO sticky_notes (${sql.raw(Object.keys(row).join(', '))})
      VALUES (${sql.join(
        Object.values(row).map((value) => sql`${value}`),
        sql`, `,
      )})`,
  )

beforeAll(async () => {
  await applyMigrations(database, { until: BEFORE })
  await db
    .insert(accounts)
    .values({ user_id: '1', handle: 'alice', created_at: 1 })
  before = await existingState()
  await applyMigrations(database, { after: BEFORE, until: STICKY })
})
afterAll(() => platform.dispose())

test('F48-AC8: Given existing tables and rows before 0087, When sticky notes are migrated, Then the existing schema and rows are unchanged', async () => {
  expect(await existingState()).toEqual(before)
})

test('F48-AC27: Given migration 0087, When its schema is inspected, Then no foreign key ties a note to a deck or a user, and a page is optional', async () => {
  expect(await db.all(sql`PRAGMA foreign_key_list('sticky_notes')`)).toEqual([])
  expect(await db.all(sql`PRAGMA table_info('sticky_notes')`)).toContainEqual(
    expect.objectContaining({ name: 'page', notnull: 0 }),
  )
})

test('F48-AC8: Given migration 0087, When its indexes are listed, Then the owner-first lookups are indexed', async () => {
  expect(await db.all(sql`PRAGMA index_list('sticky_notes')`)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ name: 'sticky_notes_deck' }),
      expect.objectContaining({ name: 'sticky_notes_external' }),
      expect.objectContaining({ name: 'sticky_notes_recent' }),
    ]),
  )
})

test('F48-AC13: Given a deck note and an external note, When they are inserted, Then the database accepts both and the external one has no page', async () => {
  await insert(deckNote)
  await insert(externalNote)
  expect(
    await db.select({ id: stickyNotes.id }).from(stickyNotes),
  ).toHaveLength(2)
})

test('F48-AC13: Given a deck note, When it has no page, Then the database accepts it', async () => {
  await insert({ ...deckNote, id: 'n3', page: null })
})

test.each([
  ['a deck note without a deck', { deck_id: null }],
  ['a deck note without a slug', { slide_slug: null }],
  [
    'a deck note that also has an external URL',
    { external_url: 'https://a.b' },
  ],
  ['an unknown target kind', { target_kind: 'article' }],
  ['a color outside the five', { color: 'pink' }],
  ['page 0', { page: 0 }],
  ['page 10000', { page: 10000 }],
])(
  'F48-AC8: Given %s, When it is inserted, Then the database refuses it',
  async (_, patch) => {
    await expect(insert({ ...deckNote, id: 'bad', ...patch })).rejects.toThrow()
  },
)

test.each([
  ['an external note with a page', { page: 1 }],
  ['an external note without a URL', { external_url: null }],
  ['an external note that has a deck', { deck_id: 'talk' }],
  ['an external note that has a slug', { slide_slug: 'talk' }],
])(
  'F48-AC13: Given %s, When it is inserted, Then the database refuses it',
  async (_, patch) => {
    await expect(
      insert({ ...externalNote, id: 'bad', ...patch }),
    ).rejects.toThrow()
  },
)

test('F48-AC8: Given a second note with the same id, When it is inserted, Then the primary key refuses it', async () => {
  await expect(insert(deckNote)).rejects.toThrow()
})

test('F48-AC4: Given duplicate notes before 0088, when migrated, then each page and external URL keeps its newest note with ties broken by ID', async () => {
  await db.delete(stickyNotes)
  for (const [prefix, row] of [
    ['page', deckNote],
    ['unknown', { ...deckNote, page: null }],
    ['external', externalNote],
  ] as const) {
    for (const [suffix, updated_at] of [
      ['z', 10],
      ['a', 20],
      ['b', 20],
    ] as const) {
      await insert({ ...row, id: prefix + suffix, updated_at })
    }
  }
  await applyMigrations(database, {
    after: STICKY,
    until: '0088_sticky_notes_one_per_page.sql',
  })
  expect(
    await db
      .select({ id: stickyNotes.id })
      .from(stickyNotes)
      .orderBy(stickyNotes.id),
  ).toEqual([{ id: 'externalb' }, { id: 'pageb' }, { id: 'unknownb' }])
})
