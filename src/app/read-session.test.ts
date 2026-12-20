import { routeOf } from '@/zero/shared'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from './routes'
import { applyMigrations } from '../db/test-migrations'
import { accounts } from '../db/schema'
import { BOOKMARK_COOKIE, parseBookmark } from '../db/read-start'
import { PREVIEW_COOKIE } from '../preview/pages'
import { authSecret } from '../auth/auth-store'
import { fileUrlKey, signFileUrl } from '../mcp/file-url'
import {
  emailOf,
  lastCode,
  OWNER_ID,
  resetTables,
  seedPerson,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { AUDIENCE, OPERATOR_ORIGIN, TEAM } from '../operator/test-support'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
beforeAll(() => applyMigrations(db))
beforeEach(() => resetTables(db))
afterAll(() => platform.dispose())

/** The arguments `withSession` was opened with, in order; none for the binding as is. */
let opened: (string | undefined)[] = []
beforeEach(() => {
  opened = []
})
const recording = new Proxy(db, {
  get(target, property) {
    if (property === 'withSession')
      return (constraint?: string) => {
        opened.push(constraint)
        return target.withSession(constraint)
      }
    const value = Reflect.get(target, property, target)
    return typeof value === 'function' ? value.bind(target) : value
  },
})

const env = {
  ...testEnv(platform.env),
  DB: recording,
  CONTENT_ORIGIN: 'https://content.example',
  OPERATOR_ORIGIN,
  ACCESS_TEAM_DOMAIN: TEAM,
  ACCESS_AUD: AUDIENCE,
} as unknown as Env

/** The address of a file of a connection that is not there: D1 is asked. */
const fileAddress = async () => {
  const secret = authSecret(env)
  if (!secret) throw new Error('the test needs an auth secret')
  const value = await signFileUrl(await fileUrlKey(secret), {
    grantId: 'no-such-grant',
    deploymentId: '00000000-0000-4000-8000-000000000000',
    fileId: 'no-such-file',
    expiresAt: Math.floor(Date.now() / 1000) + 600,
  })
  return routeOf('ALL /mcp/files/:value', { params: { value } })
}

const send = (url: string, init: RequestInit = {}) =>
  server.fetch(new Request(url, init), env)

const bookmarkOf = (response: Response) =>
  response.headers
    .getSetCookie()
    .find((cookie) => cookie.startsWith(`${BOOKMARK_COOKIE}=`))

const form = (body: Record<string, string>) => ({
  method: 'POST',
  headers: {
    Origin: TEST_ORIGIN,
    'Content-Type': 'application/x-www-form-urlencoded',
  },
  body: new URLSearchParams(body).toString(),
})

test.each(['GET', 'HEAD'])(
  'F51-AC1: Given a reader with no bookmark, When a page of the management origin is asked with %s, Then D1 is read from the nearest copy and no bookmark is kept',
  async (method) => {
    // A profile looks its handle up in D1; the session opens at that query.
    const response = await send(`${TEST_ORIGIN}/@nobody-here`, { method })
    expect(response.status).toBe(404)
    expect(opened).toEqual(['first-unconstrained'])
    expect(bookmarkOf(response)).toBeUndefined()
  },
)

test('F51-AC3, F51-AC4, F51-AC9: Given a sign-in, When the code is entered and the next page is opened, Then the write starts at the primary, keeps a bookmark of nothing but a version, and the next page reads after it signed in', async () => {
  const email = emailOf('reader')
  await seedPerson(db, OWNER_ID, 'reader')
  await drizzle(db)
    .insert(accounts)
    .values({ user_id: OWNER_ID, handle: 'reader', created_at: 1 })
  await (await send(`${TEST_ORIGIN}/login`, form({ email }))).text()
  const code = await lastCode(db, email)
  opened = []
  const entered = await send(`${TEST_ORIGIN}/login/code`, form({ email, code }))
  expect(opened).toEqual(['first-primary'])
  const kept = bookmarkOf(entered)
  expect(kept).toMatch(
    new RegExp(
      `^${BOOKMARK_COOKIE}=[^;]+; Max-Age=300; Path=/; HttpOnly; Secure; SameSite=Lax$`,
    ),
  )
  const bookmark = kept!.split(';')[0]!.split('=')[1]!
  expect(parseBookmark(bookmark)).toBe(bookmark)
  expect(kept).not.toContain(email)
  const owner = entered.headers
    .getSetCookie()
    .find((cookie) => cookie.startsWith('__Host-slide_owner='))!
    .split(';')[0]!
  opened = []
  const session = await send(`${TEST_ORIGIN}/auth/owner`, {
    headers: { Cookie: `${owner}; ${BOOKMARK_COOKIE}=${bookmark}` },
  })
  expect(opened).toEqual([bookmark])
  expect(session.status).toBe(200)
})

test('F51-AC4: Given a signed-in person, When opening the notifications marks them read, Then the page keeps a bookmark and no shared cache may keep it', async () => {
  const owner = await signIn(env, 'reader')
  opened = []
  const response = await send(`${TEST_ORIGIN}/notifications`, {
    headers: { Cookie: owner },
  })
  expect(response.status).toBe(200)
  expect(opened).toEqual(['first-unconstrained'])
  expect(bookmarkOf(response)).toBeDefined()
  expect(response.headers.get('Cache-Control')).toMatch(/^private, no-store/)
})

test('F51-AC4: Given a signed-in person, When a page that writes nothing is opened, Then no bookmark is kept', async () => {
  const owner = await signIn(env, 'reader')
  const response = await send(`${TEST_ORIGIN}/help`, {
    headers: { Cookie: owner },
  })
  expect(response.status).toBe(200)
  expect(bookmarkOf(response)).toBeUndefined()
})

test.each([
  [
    'a tool reads the state of its upload with a token',
    '/api/uploads/00000000-0000-4000-8000-000000000000',
    { Authorization: `Bearer ${'t'.repeat(40)}` },
  ],
  ['an agent fetches a file by its address', 'file', {}],
])(
  'F51-AC11: Given %s, When it is asked, Then D1 is read from the primary',
  async (_, path, headers) => {
    const at = path === 'file' ? await fileAddress() : path
    await send(`${TEST_ORIGIN}${at}`, { headers })
    expect(opened).toEqual(['first-primary'])
  },
)

test('F51-AC4: Given a bookmark cookie that is not a bookmark, When a page is asked, Then it is ignored and the reads start at the nearest copy', async () => {
  const response = await send(`${TEST_ORIGIN}/@nobody-here`, {
    headers: { Cookie: `${BOOKMARK_COOKIE}=first-primary` },
  })
  expect(response.status).toBe(404)
  expect(opened).toEqual(['first-unconstrained'])
})

test('F51-AC2: Given a reader on a deployment origin, When a file is asked, Then D1 is read from the nearest copy and no bookmark is kept', async () => {
  const response = await send(
    'https://d-00000000-0000-4000-8000-000000000000.content.example/index.html',
  )
  expect(response.status).toBe(404)
  expect(opened).toEqual(['first-unconstrained'])
  expect(bookmarkOf(response)).toBeUndefined()
})

test('F51-AC5: Given the owner preview cookie on a deployment origin, When a file is asked, Then D1 is read from the primary', async () => {
  await send(
    'https://d-00000000-0000-4000-8000-000000000000.content.example/index.html',
    { headers: { Cookie: `${PREVIEW_COOKIE}=anything` } },
  )
  expect(opened).toEqual([])
})

test.each(['GET', 'POST'])(
  'F51-AC6: Given the operator host, When it is asked with %s, Then D1 is read from the primary and no bookmark is kept',
  async (method) => {
    const response = await send(`${OPERATOR_ORIGIN}/`, {
      method,
      headers: { Cookie: `${BOOKMARK_COOKIE}=x` },
    })
    expect(opened).toEqual([])
    expect(bookmarkOf(response)).toBeUndefined()
  },
)

test('F51-AC6: Given the hourly cron, When it runs, Then D1 is read from the primary', async () => {
  const waits: Promise<unknown>[] = []
  server.scheduled(
    { cron: '17 * * * *', scheduledTime: Date.now() } as ScheduledController,
    env,
    {
      waitUntil: (promise: Promise<unknown>) => waits.push(promise),
      passThroughOnException: () => {},
    } as unknown as ExecutionContext,
  )
  await Promise.allSettled(waits)
  expect(opened).toEqual([])
})
