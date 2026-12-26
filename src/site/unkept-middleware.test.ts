import { afterAll, beforeAll, expect, test } from 'vitest'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
import {
  resetTables,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)
let cookie = ''

beforeAll(async () => {
  await applyMigrations(env.DB)
  await resetTables(env.DB)
  cookie = await signIn(env)
}, 60_000)
afterAll(() => platform.dispose())

const kept = async (path: string, headers: Record<string, string> = {}) => {
  const request = new Request(TEST_ORIGIN + path, {
    headers: { Cookie: cookie, ...headers },
  })
  return (await server.fetch(request, env)).headers.get('Cache-Control')
}

test.each(['/', '/link/meet.example/1', '/api/session'])(
  'F53-AC11: Given a signed-in reader, When %s is asked for by a request that no cache may write down, and by others, Then only the answer to the first does not say no-store',
  async (path) => {
    const told = await kept(path)
    expect(told).toMatch(/\bprivate, no-store\b/)
    expect(await kept(path, { 'Cache-Control': 'no-cache' })).toBe(told)
    expect(await kept(path, { 'Cache-Control': 'no-store' })).toBe(
      told?.replace('no-store', 'no-cache'),
    )
  },
)

test.each(['/settings', '/my/slides', '/link', '/account/export/account.json'])(
  'F35-AC27, F53-AC11: Given a signed-in reader, When %s, which is no list of public slides, is asked for by such a request, Then the answer says no-store as ever',
  async (path) => {
    const told = await kept(path)
    expect(told).toMatch(/\bno-store\b/)
    expect(await kept(path, { 'Cache-Control': 'no-store' })).toBe(told)
  },
)
