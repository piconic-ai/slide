import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import { openReadSession } from './read-session-store'
import { parseBookmark, type ReadStart } from './read-start'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
beforeAll(async () => {
  await db
    .prepare('CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT)')
    .run()
})
afterAll(() => platform.dispose())

const sessions: ReadStart[] = [{ kind: 'nearest' }, { kind: 'primary_first' }]

test.each(sessions)(
  'F51-AC8: Given a database with no copies, When a session that starts as %o writes and reads, Then it sees its write and keeps a bookmark',
  async (start) => {
    const read = openReadSession(db, start)
    await read.database
      .prepare('INSERT INTO notes (body) VALUES (?)')
      .bind(start.kind)
      .run()
    const [rows] = await read.database.batch([
      read.database
        .prepare('SELECT body FROM notes WHERE body = ?')
        .bind(start.kind),
    ])
    expect(rows?.results).toEqual([{ body: start.kind }])
    // F51-AC9: what the browser would keep is a version of the database.
    const bookmark = read.bookmark()
    expect(bookmark).not.toBeNull()
    expect(parseBookmark(bookmark ?? undefined)).toBe(bookmark)
  },
)

test('F51-AC4: Given the bookmark of a write, When a later session starts after it, Then it reads the write', async () => {
  const writer = openReadSession(db, { kind: 'primary_first' })
  await writer.database
    .prepare('INSERT INTO notes (body) VALUES (?)')
    .bind('after')
    .run()
  const bookmark = writer.bookmark()
  if (!bookmark) throw new Error('The write left no bookmark')
  const reader = openReadSession(db, { kind: 'after', bookmark })
  const row = await reader.database
    .prepare('SELECT body FROM notes WHERE body = ?')
    .bind('after')
    .first()
  expect(row).toEqual({ body: 'after' })
})

test('F51-AC4: Given a session, When it only reads and then writes, Then it reports a write only after the write is prepared', async () => {
  const read = openReadSession(db, { kind: 'nearest' })
  await read.database.prepare('SELECT 1').first()
  expect(read.wrote()).toBe(false)
  await read.database
    .prepare('INSERT INTO notes (body) VALUES (?)')
    .bind('wrote')
    .run()
  expect(read.wrote()).toBe(true)
})

test('F51-AC6: Given the primary start, When opened, Then the binding itself is used and no bookmark is kept', () => {
  const read = openReadSession(db, { kind: 'primary' })
  expect(read.database).toBe(db)
  expect(read.bookmark()).toBeNull()
})

test.each(['exec', 'dump'] as const)(
  'Given a read session, When %s is called, Then it refuses instead of reaching past the session',
  async (method) => {
    const read = openReadSession(db, { kind: 'nearest' })
    const call =
      method === 'exec' ? read.database.exec('SELECT 1') : read.database.dump()
    await expect(call).rejects.toThrow(`D1 ${method} is not available`)
  },
)
