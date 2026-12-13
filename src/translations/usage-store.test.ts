import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import { applyMigrations } from '../db/test-migrations'
import type { Reservation } from './limits'
import { reserveTranslation } from './usage-store'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB

function reservation(overrides: Partial<Reservation> = {}): Reservation {
  return {
    ownerUserId: 'author',
    chars: 10,
    now: 200,
    monthStart: 100,
    monthlyChars: 100,
    authorMonthlyChars: 100,
    windowStart: 190,
    pagesPerWindow: 1,
    ...overrides,
  }
}

async function recordUsage(owner: string, chars: number, at: number) {
  await db
    .prepare(
      'INSERT INTO translation_usage (owner_user_id, chars, created_at) VALUES (?, ?, ?)',
    )
    .bind(owner, chars, at)
    .run()
}

beforeAll(() => applyMigrations(db))
beforeEach(async () => {
  await db.prepare('DELETE FROM translation_usage').run()
})
afterAll(() => platform.dispose())

test('F50-AC26: Given author usage that leaves exactly enough characters this month, When reserved, Then the page is counted', async () => {
  const page = reservation({ authorMonthlyChars: 20 })
  await recordUsage(page.ownerUserId, 10, page.monthStart)
  expect(await reserveTranslation(db, page)).toBe(true)
})

test('F50-AC26: Given room in the global budget, When a page exceeds its author budget by one character, Then no row is added and another author can still reserve', async () => {
  const page = reservation({ authorMonthlyChars: 20 })
  await recordUsage(page.ownerUserId, 6, page.monthStart)
  await recordUsage(page.ownerUserId, 5, page.windowStart)
  expect(await reserveTranslation(db, page)).toBe(false)
  expect(
    await db.prepare('SELECT COUNT(*) AS n FROM translation_usage').first('n'),
  ).toBe(2)
  expect(await reserveTranslation(db, { ...page, ownerUserId: 'other' })).toBe(
    true,
  )
})

test('F50-AC26: Given an author who spent the budget last month, When a page is reserved this month, Then it is counted', async () => {
  const page = reservation({ authorMonthlyChars: 10 })
  await recordUsage(
    page.ownerUserId,
    page.authorMonthlyChars,
    page.monthStart - 1,
  )
  expect(await reserveTranslation(db, page)).toBe(true)
})

test("F50-AC26: Given other authors who spent more than this author may, When this author reserves a page, Then only this author's own usage counts against the author budget", async () => {
  const page = reservation({ authorMonthlyChars: 20 })
  await recordUsage('other', 30, page.monthStart)
  expect(await reserveTranslation(db, page)).toBe(true)
})

test('F50-AC26: Given an author monthly budget of zero, When a page is reserved, Then it is refused', async () => {
  expect(
    await reserveTranslation(db, reservation({ authorMonthlyChars: 0 })),
  ).toBe(false)
})

test('Given room in the month and in the window, When reserved, Then a row with the author, the characters and the time is added', async () => {
  const page = reservation()
  expect(await reserveTranslation(db, page)).toBe(true)
  const rows = await db
    .prepare('SELECT owner_user_id, chars, created_at FROM translation_usage')
    .all()
  expect(rows.results).toStrictEqual([
    {
      owner_user_id: page.ownerUserId,
      chars: page.chars,
      created_at: page.now,
    },
  ])
})

test('F50-AC14: Given usage that leaves room for exactly this page, When reserved, Then it is counted', async () => {
  const page = reservation()
  await recordUsage('other', page.monthlyChars - page.chars, page.monthStart)
  expect(await reserveTranslation(db, page)).toBe(true)
})

test('F50-AC14: Given usage that leaves one character too little, When reserved, Then it is refused and no row is added', async () => {
  const page = reservation()
  await recordUsage(
    'other',
    page.monthlyChars - page.chars + 1,
    page.monthStart,
  )
  expect(await reserveTranslation(db, page)).toBe(false)
  expect(
    await db.prepare('SELECT COUNT(*) AS n FROM translation_usage').first('n'),
  ).toBe(1)
})

test('F50-AC14: Given usage recorded in the month before, When reserved, Then it is not counted against this month', async () => {
  const page = reservation()
  await recordUsage(page.ownerUserId, page.monthlyChars, page.monthStart - 1)
  expect(await reserveTranslation(db, page)).toBe(true)
})

test('F50-AC14: Given a month that pays for nothing, When reserved, Then it is refused', async () => {
  expect(await reserveTranslation(db, reservation({ monthlyChars: 0 }))).toBe(
    false,
  )
})

test('F50-AC16: Given an author with as many pages in the window as allowed, When another page of theirs is reserved, Then it is refused', async () => {
  const page = reservation()
  await recordUsage(page.ownerUserId, 1, page.windowStart + 1)
  expect(await reserveTranslation(db, page)).toBe(false)
})

test('F50-AC16: Given that author at the cap, When a page of another author is reserved, Then it is counted', async () => {
  const page = reservation({ ownerUserId: 'other' })
  await recordUsage('author', 1, page.windowStart + 1)
  expect(await reserveTranslation(db, page)).toBe(true)
})

test('F50-AC16: Given an author whose pages are all at or before the start of the window, When reserved, Then it is counted', async () => {
  const page = reservation()
  await recordUsage(page.ownerUserId, 1, page.windowStart)
  expect(await reserveTranslation(db, page)).toBe(true)
})

test('F50-AC16: Given a window that allows no page, When reserved, Then it is refused', async () => {
  expect(await reserveTranslation(db, reservation({ pagesPerWindow: 0 }))).toBe(
    false,
  )
})

test('Given a page without characters, When reserved, Then it is refused and no row is added', async () => {
  expect(await reserveTranslation(db, reservation({ chars: 0 }))).toBe(false)
  expect(
    await db.prepare('SELECT COUNT(*) AS n FROM translation_usage').first('n'),
  ).toBe(0)
})
