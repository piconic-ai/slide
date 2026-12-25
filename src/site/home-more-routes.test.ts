import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
import {
  resetTables,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'
import { deckAfterOf, deckMoreQuery } from './home-more'
import type { HomeSlide } from './home-slides'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env

const BOB = '2'
let alice = ''

beforeAll(() => applyMigrations(db))
beforeEach(async () => {
  await resetTables(db)
  alice = await signIn(env)
  await signIn(env, 'bob', { id: BOB })
})
afterAll(() => platform.dispose())

const open = (path: string, cookie = '') =>
  server.fetch(
    new Request(`${TEST_ORIGIN}${path}`, {
      headers: cookie ? { Cookie: cookie } : {},
    }),
    env,
  )

const json = async <T>(path: string): Promise<T> => {
  const response = await open(path)
  expect(response.status, path).toBe(200)
  return (await response.json()) as T
}

const hrefs = (cards: readonly { href: string }[]) =>
  cards.map((card) => card.href)

describe('the recent slides, page by page', () => {
  test('F44-AC13: Given slides, two of them published in the same second, When the list is read two at a time, Then each comes once in order, and one published in between neither repeats nor hides one', async () => {
    await seedPublic(db, 'd1', 100, 'One')
    await seedPublic(db, 'd2', 200, 'Two')
    await seedPublic(db, 'd3', 200, 'Three', BOB)
    await seedPublic(db, 'd4', 300, 'Four')
    await seedPublic(db, 'd5', 400, 'Five')

    const first = await json<HomeSlide[]>('/api/public/slides?limit=2')
    expect(hrefs(first)).toEqual(['/@owner/d5', '/@owner/d4'])

    const second = await json<HomeSlide[]>(
      `/api/public/slides${deckMoreQuery(deckAfterOf(first[1]!), 1)}`,
    )
    // Same second: by handle, so bob's before owner's.
    expect(hrefs(second)).toEqual(['/@bob/d3', '/@owner/d2'])

    await seedPublic(db, 'd6', 500, 'Six')
    const third = await json<HomeSlide[]>(
      `/api/public/slides${deckMoreQuery(deckAfterOf(second[1]!), 1)}`,
    )
    expect(hrefs(third)).toEqual(['/@owner/d1'])
  })

  test('F44-AC13: Given more slides than one press adds, When the list asks for the most a press may, Then it gets 101 and no more', async () => {
    for (let i = 0; i < 103; i++) await seedPublic(db, `d${i}`, 100 + i, null)
    expect(
      await json<HomeSlide[]>('/api/public/slides?limit=101'),
    ).toHaveLength(101)
  }, 30000)
})

describe('a malformed page', () => {
  test.each([
    ['/api/public/slides?limit=102'],
    ['/api/public/slides?at=1&handle=alice'],
    ['/api/public/slides?at=1&handle=alice&slug='],
    ['/api/public/slides?limit=0'],
    ['/api/public/slides?limit=x'],
  ])('Given %s, When it is asked for, Then it answers 400', async (path) => {
    expect((await open(path, alice)).status).toBe(400)
  })
})
