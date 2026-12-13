import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import { z } from 'zod'
import server from '../app/routes'
import { previewLaunches } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  postFrameLaunch,
  resetTables,
  seedDeck,
  seedDeployment,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from './test-support'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env

beforeAll(() => applyMigrations(db))
beforeEach(async () => {
  await resetTables(db)
  await seedDeck(db, 'talk')
})
afterAll(() => platform.dispose())

function post(
  cookie: string,
  body: string,
  deck = 'talk',
  origin = TEST_ORIGIN,
) {
  const headers = new Headers({
    Origin: origin,
    'Content-Type': 'application/json',
  })
  if (cookie) headers.set('Cookie', cookie)
  return server.fetch(
    new Request(`${TEST_ORIGIN}/api/slides/${deck}/preview-launch`, {
      method: 'POST',
      headers,
      body,
    }),
    env,
  )
}

async function issue(cookie: string, deploymentId: string, deck = 'talk') {
  const response = await post(cookie, JSON.stringify({ deploymentId }), deck)
  expect(response.status).toBe(200)
  expect(response.headers.get('Cache-Control')).toBe('no-store')
  return z
    .strictObject({ token: z.string().min(1) })
    .parse(await response.json()).token
}

const launch = (deploymentId: string, token: string) =>
  postFrameLaunch(
    env,
    `https://d-${deploymentId}.content.example/_preview/launch?page=2`,
    token,
  )

test.each([
  ['no session cookie', 401],
  ['a foreign origin', 403],
  ['another author', 404],
] as const)(
  'F49-AC43: Given %s, When a ready version is requested, Then the API returns %i and issues no token',
  async (condition, status) => {
    const deploymentId = await seedDeployment(db, 'talk')
    const cookie =
      condition === 'no session cookie'
        ? ''
        : condition === 'another author'
          ? await signIn(env, 'other', { id: '1' })
          : await signIn(env)
    const origin =
      condition === 'a foreign origin' ? 'https://other.example' : TEST_ORIGIN
    const response = await post(
      cookie,
      JSON.stringify({ deploymentId }),
      'talk',
      origin,
    )
    expect(response.status).toBe(status)
    if (status === 404)
      expect(await response.json()).toEqual({ error: 'Deck not found' })
    expect(await drizzle(db).$count(previewLaunches)).toBe(0)
  },
)

test.each(['another deck', 'a missing version', 'an uploading version'])(
  'F49-AC43: Given %s, When the owner requests a token, Then the version is not found',
  async (condition) => {
    const cookie = await signIn(env)
    await seedDeck(db, 'second')
    const deploymentId =
      condition === 'another deck'
        ? await seedDeployment(db, 'second')
        : condition === 'a missing version'
          ? crypto.randomUUID()
          : await seedDeployment(db, 'talk', 'uploading')
    const response = await post(cookie, JSON.stringify({ deploymentId }))
    expect(response.status).toBe(404)
    expect(await response.json()).toEqual({ error: 'Version not found' })
    expect(await drizzle(db).$count(previewLaunches)).toBe(0)
  },
)

test.each(['not json', '{"deploymentId":"invalid"}'])(
  'F49-AC43: Given the invalid body %s, When the owner requests a token, Then the API returns 400',
  async (body) => {
    expect((await post(await signIn(env), body)).status).toBe(400)
    expect(await drizzle(db).$count(previewLaunches)).toBe(0)
  },
)

test('F49-AC43: Given a token for a ready version, When frames submit it, Then only its version can use it once', async () => {
  const cookie = await signIn(env)
  const id = await seedDeployment(db, 'talk')
  const other = await seedDeployment(db, 'talk')
  const token = await issue(cookie, id)
  expect((await launch(other, token)).status).toBe(403)
  expect((await launch(id, token)).status).toBe(200)
  expect((await launch(id, token)).status).toBe(403)
})

test('F49-AC47: Given a ready version, When its owner requests 21 tokens, Then only the newest 20 open frames', async () => {
  const cookie = await signIn(env)
  const id = await seedDeployment(db, 'talk')
  const oldest = await issue(cookie, id)
  const tokens: string[] = []
  for (let i = 0; i < 20; i++) tokens.push(await issue(cookie, id))
  expect((await launch(id, oldest)).status).toBe(403)
  for (const token of tokens) expect((await launch(id, token)).status).toBe(200)
})

test('F49-AC47: Given a public version, When its owner requests a token, Then the API issues one', async () => {
  const id = await seedPublic(db, 'published', 1, null)
  await issue(await signIn(env), id, 'published')
})
