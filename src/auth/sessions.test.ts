import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  test,
  vi,
} from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { authSession } from '../db/auth-schema'
import { invitedEmails } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { squarePng } from '../profile/test-picture'
import {
  OWNER_ID,
  resetTables,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { sweepSignups } from './signup-store'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const orm = drizzle(db)
const env = testEnv(platform.env)

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
const LIFETIME = /Max-Age=2592000/

beforeAll(() => applyMigrations(db))
beforeEach(() => resetTables(db), 30_000)
afterEach(() => vi.useRealTimers())
afterAll(() => platform.dispose())

const visit = (path: string, cookie: string) =>
  server.fetch(
    new Request(`${TEST_ORIGIN}${path}`, { headers: { Cookie: cookie } }),
    env,
  )
const post = (path: string, cookie: string) =>
  server.fetch(
    new Request(`${TEST_ORIGIN}${path}`, {
      method: 'POST',
      headers: {
        Cookie: cookie,
        Origin: TEST_ORIGIN,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams(),
    }),
    env,
  )
const signedIn = async (cookie: string) =>
  (await visit('/auth/owner', cookie)).status === 200
const ownerCookieOf = (response: Response) =>
  response.headers
    .getSetCookie()
    .find((value) => value.startsWith('__Host-slide_owner='))

/** Moves the clock the service and Better Auth read, leaving timers alone. */
function clockAt(time: number) {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(time)
}

test('F28-AC102: Given a person signed in on a PC, When they also sign in on a phone, Then both devices stay signed in', async () => {
  const pc = await signIn(env, 'owner')
  const phone = await signIn(env, 'owner')
  expect(await signedIn(pc)).toBe(true)
  expect(await signedIn(phone)).toBe(true)
  expect(await orm.$count(authSession)).toBe(2)
})

test('F28-AC127: Given a person who keeps using the service every 29 days, When 87 days pass since signing in, Then they are still signed in and the cookie is renewed', async () => {
  const start = Date.now()
  clockAt(start)
  const cookie = await signIn(env, 'owner')
  for (let step = 1; step <= 3; step++) {
    clockAt(start + step * 29 * DAY)
    const response = await visit('/auth/owner', cookie)
    expect(response.status, `after ${step * 29} days`).toBe(200)
    expect(ownerCookieOf(response)).toMatch(LIFETIME)
  }
})

test.each(['/my/slides', `/avatars/${OWNER_ID}`, '/settings'])(
  'F28-AC127: Given a session last renewed 29 days ago, When %s is opened, Then the renewed cookie comes back with it',
  async (path) => {
    const start = Date.now()
    clockAt(start)
    const cookie = await signIn(env, 'owner')
    clockAt(start + 29 * DAY)
    const response = await visit(path, cookie)
    // A person with no picture gets 404 (their initial); that answer counts too.
    await response.arrayBuffer()
    const renewed = response.headers
      .getSetCookie()
      .filter((value) => value.startsWith('__Host-slide_owner='))
    expect(renewed).toHaveLength(1)
    expect(renewed[0]).toMatch(LIFETIME)
    const cacheControl = response.headers.get('cache-control') ?? ''
    expect(cacheControl).toContain('private, no-store')
    if (response.headers.get('content-type')?.startsWith('text/html'))
      expect(cacheControl).toContain('no-transform')
  },
)

test('F28-AC127: Given an uploaded picture kept for a year under its version, When it is fetched with a session due for renewal, Then the renewed cookie comes with no shared caching', async () => {
  const start = Date.now()
  clockAt(start)
  const cookie = await signIn(env, 'owner', { name: 'Owner' })
  const form = new FormData()
  form.set('picture', new File([squarePng() as BlobPart], 'face.png'))
  const uploaded = await server.fetch(
    new Request(`${TEST_ORIGIN}/settings/picture`, {
      method: 'POST',
      headers: { Cookie: cookie, Origin: TEST_ORIGIN },
      body: form,
    }),
    env,
  )
  expect(uploaded.status).toBe(303)
  const { avatarUrl } = (await (
    await visit('/api/session', cookie)
  ).json()) as {
    avatarUrl: string
  }
  // Without a renewal, the versioned picture may be kept anywhere.
  const shared = await server.fetch(
    new Request(`${TEST_ORIGIN}${avatarUrl}`),
    env,
  )
  await shared.arrayBuffer()
  expect(shared.headers.get('cache-control')).toContain('public')

  clockAt(start + 2 * HOUR)
  const response = await visit(avatarUrl, cookie)
  await response.arrayBuffer()
  expect(response.status).toBe(200)
  expect(ownerCookieOf(response)).toMatch(LIFETIME)
  expect(response.headers.get('cache-control')).toBe('private, no-store')
})

test('Given a session that another device ends while this request renews it, When the page is opened, Then it reads as signed out instead of failing', async () => {
  const start = Date.now()
  clockAt(start)
  const cookie = await signIn(env, 'owner')
  clockAt(start + 2 * HOUR)
  // The renewal finds no row, as when the row went between read and write.
  const racing = new Proxy(db, {
    get(target, key, receiver) {
      // The request entry opens a session (F51); keep its queries here.
      if (key === 'withSession') return () => receiver
      if (key === 'prepare')
        return (query: string) =>
          target.prepare(
            /^update "auth_session"/i.test(query)
              ? query.replace(/ where /i, ' where 0 and ')
              : query,
          )
      const value = Reflect.get(target, key)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
  const response = await server.fetch(
    new Request(`${TEST_ORIGIN}/settings`, { headers: { Cookie: cookie } }),
    { ...env, DB: racing },
  )
  expect(response.status).toBe(401)
})

test('F28-AC127, F53-AC12: Given a session that is due, When a list of slides is opened, Then the page brings no cookie, for the browser to keep it, and the session it asks for next is renewed', async () => {
  const start = Date.now()
  clockAt(start)
  const cookie = await signIn(env, 'owner')
  clockAt(start + 2 * HOUR)
  for (const list of ['/', '/link/connpass.com/event/1']) {
    const response = await visit(list, cookie)
    expect(response.headers.getSetCookie()).toEqual([])
    expect(response.headers.get('Cache-Control')).toMatch(/^private, no-cache/)
  }
  expect(ownerCookieOf(await visit('/api/session', cookie))).toMatch(LIFETIME)
})

test('F28-AC128: Given a session renewed less than an hour ago, When it is used again, Then it is not renewed again', async () => {
  const start = Date.now()
  clockAt(start)
  const cookie = await signIn(env, 'owner')
  clockAt(start + 59 * 60 * 1000)
  const response = await visit('/auth/owner', cookie)
  expect(response.status).toBe(200)
  expect(ownerCookieOf(response)).toBeUndefined()
})

test.each([
  [30 * DAY + 1000, false],
  [30 * DAY - 1000, true],
])(
  'F28-AC128: Given a session left unused, When %i ms pass since it was last extended, Then signed in is %s',
  async (idle, expected) => {
    const start = Date.now()
    clockAt(start)
    const cookie = await signIn(env, 'owner')
    clockAt(start + idle)
    expect(await signedIn(cookie)).toBe(expected)
  },
)

test('F28-AC72, F28-AC127: Given a newcomer who signed in 25 hours ago and opened the welcome page 2 hours ago, When the hourly sweep runs, Then their sign-in is kept', async () => {
  const start = Date.now()
  clockAt(start)
  const cookie = await signIn(env, 'newbie', { welcomed: false })
  clockAt(start + 23 * HOUR)
  await (await visit('/welcome', cookie)).arrayBuffer()
  const later = start + 25 * HOUR
  clockAt(later)
  expect((await sweepSignups(db, Math.floor(later / 1000))).users).toBe(0)
  expect(await orm.$count(authSession)).toBe(1)
})

test('F28-AC105: Given a person signed in on two devices, When they sign out on one, Then only that device is signed out', async () => {
  const pc = await signIn(env, 'owner')
  const phone = await signIn(env, 'owner')
  expect((await post('/auth/logout', pc)).status).toBe(303)
  expect(await signedIn(pc)).toBe(false)
  expect(await signedIn(phone)).toBe(true)
})

test('F28-AC107: Given a person signed in on two devices, When the operator takes their address off the invitations, Then both devices are signed out', async () => {
  const pc = await signIn(env, 'owner')
  const phone = await signIn(env, 'owner')
  await orm.delete(invitedEmails)
  expect(await signedIn(pc)).toBe(false)
  expect(await signedIn(phone)).toBe(false)
  expect(await orm.$count(authSession, eq(authSession.userId, OWNER_ID))).toBe(
    0,
  )
})

test('F28-AC107: Given a person signed in on two devices, When they delete their account on one, Then both devices are signed out', async () => {
  const pc = await signIn(env, 'owner')
  const phone = await signIn(env, 'owner')
  const response = await server.fetch(
    new Request(`${TEST_ORIGIN}/account/delete`, {
      method: 'POST',
      headers: {
        Cookie: pc,
        Origin: TEST_ORIGIN,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ confirm: 'owner' }),
    }),
    env,
  )
  expect(response.status).toBe(303)
  expect(await signedIn(pc)).toBe(false)
  expect(await signedIn(phone)).toBe(false)
})

/** The last word on the sign-in cookie: what the browser keeps. */
const lastOwnerCookie = (response: Response) =>
  response.headers
    .getSetCookie()
    .filter((value) => value.startsWith('__Host-slide_owner='))
    .at(-1)

test('F28-AC77, F28-AC127: Given a session due for renewal, When the person deletes their account, Then the response ends the cookie instead of renewing it', async () => {
  const start = Date.now()
  clockAt(start)
  const cookie = await signIn(env, 'owner')
  clockAt(start + 2 * HOUR)
  const response = await server.fetch(
    new Request(`${TEST_ORIGIN}/account/delete`, {
      method: 'POST',
      headers: {
        Cookie: cookie,
        Origin: TEST_ORIGIN,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ confirm: 'owner' }),
    }),
    env,
  )
  expect(response.status).toBe(303)
  expect(lastOwnerCookie(response)).toMatch(
    /Max-Age=0|Expires=Thu, 01 Jan 1970/,
  )
})

test('F28-AC56, F28-AC127: Given a newcomer whose session is due for renewal, When they leave before signing up, Then the response ends the cookie instead of renewing it', async () => {
  const start = Date.now()
  clockAt(start)
  const cookie = await signIn(env, 'newbie', { welcomed: false })
  clockAt(start + 2 * HOUR)
  const response = await post('/welcome/leave', cookie)
  expect(response.status).toBe(303)
  expect(lastOwnerCookie(response)).toMatch(
    /Max-Age=0|Expires=Thu, 01 Jan 1970/,
  )
})
