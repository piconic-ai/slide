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

test.each(['/api/session', '/api/sticky-notes/slides'])(
  'F53-AC12: Given a signed-in reader, When %s, which lists ask for, is asked for by a request that no cache may write down, and by others, Then only the answer to the first does not say no-store',
  async (path) => {
    const told = await kept(path)
    expect(told).toMatch(/\bprivate, no-store\b/)
    expect(await kept(path, { 'Cache-Control': 'no-cache' })).toBe(told)
    expect(await kept(path, { 'Cache-Control': 'no-store' })).toBe(
      told?.replace('no-store', 'no-cache'),
    )
  },
)

test.each([
  '/',
  '/?lang=en',
  '/link/connpass.com/event/1',
  '/@owner',
  '/@owner/followers',
  '/communities',
])(
  'F53-AC12: Given a signed-in reader, When the list %s is asked for, Then the browser may keep it for them alone, and is to ask for it again each time',
  async (path) => {
    expect(await kept(path)).toMatch(/^private, no-cache\b/)
  },
)

test.each(['/settings', '/my/slides', '/link', '/account/export/account.json'])(
  'F35-AC27, F53-AC15: Given a signed-in reader, When %s, which is no list of public slides, is asked for by such a request, Then the answer says no-store as ever',
  async (path) => {
    const told = await kept(path)
    expect(told).toMatch(/\bno-store\b/)
    expect(await kept(path, { 'Cache-Control': 'no-store' })).toBe(told)
  },
)
