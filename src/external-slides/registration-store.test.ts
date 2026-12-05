import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from 'wrangler'
import { decks, relatedLinks } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { parseRegistration } from './registration'
import { registerExternalSlide } from './registration-store'

const platform = await getPlatformProxy<Env>({ persist: false })
const database = platform.env.DB
const db = drizzle(database)
beforeAll(() => applyMigrations(database))
afterAll(() => platform.dispose())

function register(owner: string, url: string) {
  const source = parseRegistration(url)
  if (!source.ok) throw new Error(source.reason)
  return registerExternalSlide(database, source.value, {
    owner,
    now: 10,
    startsPerDay: 1,
    cap: null,
    frameRefusal: null,
  })
}

test('F47-AC4, F47-AC5, F47-AC6, F47-AC7: Given two authors claiming equivalent URLs concurrently, When the winner retries at quota, Then their existing slide is returned with exactly one source link', async () => {
  const urls = ['http://www.example.org/talk', 'https://example.org/talk/']
  const results = await Promise.all(
    urls.map((url, i) => register(String(i), url)),
  )
  expect(results.map((result) => result.kind).sort()).toEqual([
    'claimed',
    'created',
  ])
  const winner = results.findIndex((result) => result.kind === 'created')
  const created = results[winner]
  expect(await register(String(winner), urls[1 - winner]!)).toEqual({
    slug: created?.kind === 'created' ? created.slug : undefined,
    kind: 'existing',
  })
  expect(
    await register(String(winner), 'https://example.org/different'),
  ).toEqual({ kind: 'daily_starts_exceeded' })
  expect(await db.$count(decks)).toBe(1)
  expect(await db.select({ url: relatedLinks.url }).from(relatedLinks)).toEqual(
    [{ url: urls[winner] }],
  )
})
