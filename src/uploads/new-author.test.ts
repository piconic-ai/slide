import { eq, isNull } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import * as discovery from '../communities/external-oembed-client'
import { accounts, decks, deployments } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { failureMessage } from '../drops/text'
import { saveExternalSlide } from '../mcp/external-slide-api'
import { startFor } from '../mcp/receive-api'
import {
  OWNER_ID,
  resetTables,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { parseInventoryStructure } from './inventory'

const platform = await getPlatformProxy<Env>({ persist: false })
const database = platform.env.DB
const db = drizzle(database)
/** As the service runs, where a new author may put up 30 new slides in a day (F42-AC31). */
const byDefault = {
  ...testEnv(platform.env),
  UPLOAD_LIMITS: { activeSessions: 100, startsPerDay: 1000 },
} as unknown as Env
/** Fewer show the same, and are made in time on a slow machine. */
const LIMIT = 3
const env = {
  ...byDefault,
  NEW_AUTHOR_LIMITS: { perDay: LIMIT },
} as unknown as Env
const html = '<!doctype html><title>x</title>'
const sha256 = async (text: string) =>
  Buffer.from(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)),
  ).toString('hex')
const inventoryOf = async (body: string) => ({
  entry: 'index.html',
  files: [
    {
      path: 'index.html',
      size: new TextEncoder().encode(body).length,
      sha256: await sha256(body),
    },
  ],
})
let n = 0
const attempt = () => `new-author-attempt-${String(++n).padStart(4, '0')}`
let cookie = ''

beforeAll(() => applyMigrations(database))
beforeEach(async () => {
  // Registering an external slide reads its page; nothing leaves the test.
  vi.spyOn(discovery, 'discoverFrameRefusal').mockResolvedValue(null)
  vi.spyOn(discovery, 'discoverExternalPage').mockResolvedValue(null)
  await resetTables(database)
  cookie = await signIn(env, 'fresh')
  // Registered a day ago: a new author.
  await db
    .update(accounts)
    .set({ created_at: Math.floor(Date.now() / 1000) - 86_400 })
    .where(eq(accounts.user_id, OWNER_ID))
}, 30_000)
afterAll(() => platform.dispose())

/** Starts a new slide from the browser's route, as the page and a drop do. */
async function browserNew(
  target: Env = env,
  tryAttempt = attempt(),
  body = `${html}${n}`,
) {
  const response = await server.fetch(
    new Request(`${TEST_ORIGIN}/api/slides`, {
      method: 'POST',
      headers: {
        Cookie: cookie,
        Origin: TEST_ORIGIN,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        attempt: tryAttempt,
        name: { title: `slide ${n}` },
        ...(await inventoryOf(body)),
      }),
    }),
    target,
  )
  return { status: response.status, body: (await response.json()) as any }
}
async function browserVersion(slug: string) {
  const response = await server.fetch(
    new Request(`${TEST_ORIGIN}/api/slides/${slug}/uploads`, {
      method: 'POST',
      headers: {
        Cookie: cookie,
        Origin: TEST_ORIGIN,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        attempt: attempt(),
        ...(await inventoryOf(`${html}v${n}`)),
      }),
    }),
    env,
  )
  return response.status
}
/** Starts a new slide as an agent does. */
async function agentNew(target: Env = env) {
  const inventory = parseInventoryStructure(await inventoryOf(`${html}a${++n}`))
  return startFor(
    { env: target, ownerUserId: OWNER_ID },
    { kind: 'new', name: { title: `agent ${n}` } },
    inventory,
  )
}

/** Starts `count` new slides from the browser, one after another, each made. */
async function browserNewMany(count: number, target: Env = env) {
  for (let i = 0; i < count; i++)
    expect((await browserNew(target)).status).toBe(201)
}
/** Registers an external slide from the page's form; answers where it leads. */
async function externalNew() {
  const response = await server.fetch(
    new Request(`${TEST_ORIGIN}/my/slides/register-external`, {
      method: 'POST',
      headers: { Cookie: cookie, Origin: TEST_ORIGIN },
      body: new URLSearchParams({
        url: `https://speakerdeck.com/example/talk-${++n}`,
      }),
    }),
    env,
  )
  expect(response.status).toBe(303)
  return response.headers.get('Location') ?? ''
}

const nowSeconds = () => Math.floor(Date.now() / 1000)

test('F42-AC31 F42-AC32: Given a new author, When they start 31 new slides in a day, Then 30 are made and the last is refused as over the limit', async () => {
  await browserNewMany(30, byDefault)
  const refused = await browserNew(byDefault)
  expect(refused.status).toBe(429)
  expect(refused.body.code).toBe('new_author_limit')
  expect(await db.$count(decks)).toBe(30)
})

test('F42-AC32: Given a new author at the limit, When they start one more new slide, Then it is refused with the code and 24 hours after the oldest one was made, and no slide is made', async () => {
  await browserNewMany(LIMIT)
  const [oldest] = await db
    .select({ at: decks.created_at })
    .from(decks)
    .orderBy(decks.created_at)
  const refused = await browserNew()
  expect(refused.status).toBe(429)
  expect(refused.body.code).toBe('new_author_limit')
  expect(Number(refused.body.availableAt)).toBe(oldest!.at + 86_400)
  expect(Number(refused.body.availableAt)).toBeGreaterThan(nowSeconds())
  expect(await db.$count(decks)).toBe(LIMIT)
})

test('F42-AC31: Given slides up to the limit made 24 hours and 5 seconds ago, When the author starts new slides, Then they have left the window and as many more are made, and the next is refused', async () => {
  await browserNewMany(LIMIT)
  await db.update(decks).set({ created_at: nowSeconds() - 86_400 - 5 })
  await browserNewMany(LIMIT)
  expect((await browserNew()).status).toBe(429)
})

test('F42-AC32: Given slides up to the limit, of which only the oldest is about to leave, When the author starts one, Then it is refused until that one leaves and the time named is when it does', async () => {
  await browserNewMany(LIMIT)
  const now = nowSeconds()
  const rows = await db.select({ id: decks.id }).from(decks)
  await db
    .update(decks)
    .set({ created_at: now - 86_400 + 60 })
    .where(eq(decks.id, rows[0]!.id))
  const refused = await browserNew()
  expect(refused.status).toBe(429)
  expect(Number(refused.body.availableAt)).toBe(now + 60)
  await db
    .update(decks)
    .set({ created_at: now - 86_400 - 1 })
    .where(eq(decks.id, rows[0]!.id))
  expect((await browserNew()).status).toBe(201)
})

test('F42-AC31: Given a new author who may put up 3 slides and 10 starts at once, When they all run, Then only 3 slides are made, and the rest are refused as over the limit', async () => {
  const results = await Promise.all(
    Array.from({ length: 10 }, () => browserNew()),
  )
  // Name every distinct answer, so a failure shows which one was wrong.
  const answers = new Map<string, number>()
  for (const { status, body } of results) {
    const key = `${status} ${body.code ?? 'created'}`
    answers.set(key, (answers.get(key) ?? 0) + 1)
  }
  expect(Object.fromEntries(answers)).toEqual({
    '201 created': 3,
    '429 new_author_limit': 7,
  })
  expect(await db.$count(decks)).toBe(3)
})

test('F42-AC31: Given slides up to the limit that other starts at once made after this start began, When it finds the limit reached, Then it is refused as over the limit and not answered busy', async () => {
  await browserNewMany(LIMIT)
  const began = nowSeconds()
  // Made a moment after the start below began, as a slower start sees them.
  await db.update(decks).set({ created_at: began + 3 })
  vi.useFakeTimers({ toFake: ['Date'], now: began * 1000 })
  try {
    // The clock moves on once the start has tried to make its slide.
    const later = new Proxy(platform.env.DB, {
      get(target, key, receiver) {
        // The request entry opens a session (F51); keep its queries here.
        if (key === 'withSession') return () => receiver
        const value = Reflect.get(target, key)
        if (key !== 'batch') {
          return typeof value === 'function' ? value.bind(target) : value
        }
        return async (...args: unknown[]) => {
          const result = await value.apply(target, args)
          vi.setSystemTime((began + 5) * 1000)
          return result
        }
      },
    })
    const result = await browserNew({ ...env, DB: later } as unknown as Env)
    expect({ status: result.status, code: result.body.code }).toEqual({
      status: 429,
      code: 'new_author_limit',
    })
  } finally {
    vi.useRealTimers()
  }
  expect(await db.$count(decks)).toBe(LIMIT)
})

test('F42-AC20: Given a new author at the limit, When an agent and the page each start a new slide, Then both are refused with the same reason and the same time', async () => {
  await browserNewMany(LIMIT)
  const fromPage = await browserNew()
  const fromAgent = await agentNew()
  expect(fromAgent.ok).toBe(false)
  if (fromAgent.ok) return
  expect(fromAgent.refusal.code).toBe('new_author_limit')
  const at = new Date(Number(fromPage.body.availableAt) * 1000)
    .toISOString()
    .replace('.000Z', 'Z')
  expect(fromAgent.refusal.message).toContain(at)
  expect(await db.$count(decks)).toBe(LIMIT)
})

test('F42-AC20: Given a new author who made one slide less than the limit in the browser, When an agent starts a new slide and then another, Then the first is let through and the second is refused, since both count together', async () => {
  await browserNewMany(LIMIT - 1)
  expect((await agentNew()).ok).toBe(true)
  const refused = await agentNew()
  expect(refused.ok).toBe(false)
  expect(await db.$count(decks)).toBe(LIMIT)
  expect((await browserNew()).status).toBe(429)
})

test('F42-AC19: Given a new author at the limit, When they put up a new version of a slide they already have, Then it is allowed, and it uses no room', async () => {
  const first = await browserNew()
  await browserNewMany(LIMIT - 1)
  expect((await browserNew()).status).toBe(429)
  expect(await browserVersion(first.body.slug)).toBe(201)
  expect(await browserVersion(first.body.slug)).toBe(201)
  expect(await db.$count(decks)).toBe(LIMIT)
})

test('F42-AC19: Given a start that was made before and is repeated, When the author is at the limit, Then it continues and is not counted again', async () => {
  const again = attempt()
  const first = await browserNew(env, again, 'same')
  await browserNewMany(LIMIT - 1)
  expect((await browserNew()).status).toBe(429)
  const repeated = await browserNew(env, again, 'same')
  expect(repeated.status).toBe(201)
  expect(repeated.body.slug).toBe(first.body.slug)
  expect(await db.$count(decks)).toBe(LIMIT)
})

test('F42-AC21: Given a person who registered 8 days ago, When they start one new slide more than the limit, Then none is refused', async () => {
  await db
    .update(accounts)
    .set({ created_at: Math.floor(Date.now() / 1000) - 8 * 86_400 })
    .where(eq(accounts.user_id, OWNER_ID))
  await browserNewMany(LIMIT + 1)
})

test('F42-AC22: Given a limit of 1 in the setting, When a new author starts a second new slide, Then it is refused, and a mistaken setting leaves the limit at 30', async () => {
  const one = { ...env, NEW_AUTHOR_LIMITS: { perDay: 1 } } as unknown as Env
  expect((await browserNew(one)).status).toBe(201)
  expect((await browserNew(one)).status).toBe(429)
  const mistaken = {
    ...env,
    NEW_AUTHOR_LIMITS: { perDay: -3 },
  } as unknown as Env
  await browserNewMany(29, mistaken)
  expect((await browserNew(mistaken)).status).toBe(429)
})

/** Finishes the first upload of every slide, as the sender's last call does. */
async function finishUploads() {
  await db.update(deployments).set({ state: 'ready', ready_at: nowSeconds() })
}

test('F42-AC19: Given slides the new author put up and then deleted, When they start another, Then the deleted ones still count', async () => {
  await browserNewMany(LIMIT)
  await finishUploads()
  await db.update(decks).set({ deleted_at: 1 })
  expect((await browserNew()).status).toBe(429)
})

test('F42-AC33: Given first uploads that failed, When a new author starts again as often as the limit and then once more, Then that one is made, and no slide is left over', async ({
  signal,
}) => {
  for (let round = 0; round < LIMIT + 1; round++) {
    // A test that ran out of time must not go on writing into the next one.
    signal.throwIfAborted()
    expect((await browserNew()).status).toBe(201)
    signal.throwIfAborted()
    // The content was refused: the upload failed and nothing was put up.
    await db.update(deployments).set({
      state: 'failed',
      failure_reason: 'content_refused',
    })
  }
  expect(await db.$count(decks, isNull(decks.deleted_at))).toBe(1)
})

test('F42-AC33: Given first uploads that expired because the browser was closed, When a new author starts again, Then the expired ones do not count', async ({
  signal,
}) => {
  for (let round = 0; round < LIMIT; round++) {
    signal.throwIfAborted()
    expect((await browserNew()).status).toBe(201)
    signal.throwIfAborted()
    await db.update(deployments).set({ state: 'expired' })
  }
  await browserNewMany(LIMIT)
  expect((await browserNew()).status).toBe(429)
})

test('F42-AC33: Given a first upload still open, When the new author is at the limit with open uploads, Then they count, and when the uploads are given up they stop counting', async () => {
  await browserNewMany(LIMIT)
  expect((await browserNew()).status).toBe(429)
  await db.update(deployments).set({ state: 'expired' })
  expect((await browserNew()).status).toBe(201)
})

test('F42-AC33: Given slides up to the limit, 1 of them deleted after and 1 whose first upload failed, When the new author starts, Then the put up ones count, deleted or not, and the failed one does not', async () => {
  await browserNewMany(LIMIT)
  await finishUploads()
  const rows = await db.select({ id: decks.id }).from(decks)
  await db.update(decks).set({ deleted_at: 1 }).where(eq(decks.id, rows[0]!.id))
  await db
    .update(deployments)
    .set({ state: 'failed', ready_at: null, failure_reason: 'content_refused' })
    .where(eq(deployments.deck_id, rows[1]!.id))
  // Counted: the ready ones and the deleted ready one. Room for one more.
  expect((await browserNew()).status).toBe(201)
  expect((await browserNew()).status).toBe(429)
})

test('F42-AC31, F42-AC33: Given a new author who put up one slide less than the limit, When they register an external slide, Then it is made and counted, and the next new slide is refused whether uploaded, registered or started by an agent', async () => {
  await browserNewMany(LIMIT - 1)
  expect(await externalNew()).toMatch(/^\/my\/slides\/external-[0-9a-f-]+$/)
  expect(await db.$count(decks)).toBe(LIMIT)
  const uploaded = await browserNew()
  expect(uploaded.status).toBe(429)
  expect(uploaded.body.code).toBe('new_author_limit')
  expect(await externalNew()).toBe(
    `/my/slides?registration=new_author_limit&available=${uploaded.body.availableAt}`,
  )
  expect(await agentNew()).toMatchObject({ ok: false })
  expect(await db.$count(decks)).toBe(LIMIT)
})

test('F42-AC32: Given a new author at the limit, When they register an external slide from the page and from an agent, Then both are refused with the reason and the same time an upload names, and no slide is made', async () => {
  await browserNewMany(LIMIT)
  const availableAt = Number((await browserNew()).body.availableAt)
  const location = await externalNew()
  expect(location).toBe(
    `/my/slides?registration=new_author_limit&available=${availableAt}`,
  )
  const page = await server.fetch(
    new Request(TEST_ORIGIN + location, { headers: { Cookie: cookie } }),
    env,
  )
  expect(await page.text()).toContain(
    failureMessage({ reason: 'new_author_limit', availableAt }, 'ja'),
  )
  const fromAgent = await saveExternalSlide(
    env,
    OWNER_ID,
    'https://speakerdeck.com/example/from-agent',
  )
  expect(fromAgent.isError).toBe(true)
  expect(fromAgent.structuredContent).toMatchObject({
    error: 'new_author_limit',
  })
  expect(String(fromAgent.structuredContent?.message)).toContain(
    new Date(availableAt * 1000).toISOString().replace('.000Z', 'Z'),
  )
  expect(await db.$count(decks)).toBe(LIMIT)
})

test('F42-AC33: Given an external slide the new author registered and then deleted, When they have put up as many more as the limit leaves and start another, Then the deleted registration still counts', async () => {
  expect(await externalNew()).toMatch(/^\/my\/slides\/external-/)
  await db.update(decks).set({ deleted_at: 1 })
  await browserNewMany(LIMIT - 1)
  expect((await browserNew()).status).toBe(429)
})

test('F42-AC33: Given external slides up to the limit registered 24 hours and 5 seconds ago, When the new author starts a new slide, Then they have left the window and it is made', async () => {
  for (let i = 0; i < LIMIT; i++)
    expect(await externalNew()).toMatch(/^\/my\/slides\/external-/)
  expect(await externalNew()).toMatch(
    /^\/my\/slides\?registration=new_author_limit&available=\d+$/,
  )
  await db.update(decks).set({ created_at: nowSeconds() - 86_400 - 5 })
  expect((await browserNew()).status).toBe(201)
})

test('F42-AC20: Given someone who is not a registered author, When they start a new slide, Then the author check refuses them as before and the limit is not what answers', async () => {
  const stranger = await server.fetch(
    new Request(`${TEST_ORIGIN}/api/slides`, {
      method: 'POST',
      headers: {
        Origin: TEST_ORIGIN,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        attempt: attempt(),
        ...(await inventoryOf(html)),
      }),
    }),
    env,
  )
  expect(stranger.status).toBe(401)
})
