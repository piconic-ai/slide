import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
import {
  INVITED_ID,
  OWNER_ID,
  signIn,
  TEST_ORIGIN,
  testEnv,
  withInvited,
} from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'
import {
  readTranslationAllowed,
  setTranslationAllowed,
} from '../translations/author-setting-store'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = withInvited(testEnv(platform.env))
let alice: string

beforeAll(async () => {
  await applyMigrations(env.DB)
  alice = await signIn(env, 'alice')
  await signIn(env, 'bob', { id: INVITED_ID })
})
beforeEach(async () => {
  await setTranslationAllowed(env.DB, OWNER_ID, true, 1)
  await setTranslationAllowed(env.DB, INVITED_ID, true, 1)
})
afterAll(() => platform.dispose())

const post = (fields: Record<string, string>, cookie = alice) =>
  server.fetch(
    new Request(new URL('/settings/translation', TEST_ORIGIN), {
      method: 'POST',
      headers: {
        Cookie: cookie,
        Origin: TEST_ORIGIN,
        Accept: 'application/json',
      },
      body: new URLSearchParams(fields),
    }),
    env,
  )

test('F50-AC30: Given a signed-in author, When she stops translation, Then the response and stored setting show it is stopped', async () => {
  const result = await post({ allowed: '0' })
  expect(result.status).toBe(200)
  expect(await result.json()).toEqual({ allowed: false })
  expect(await readTranslationAllowed(env.DB, OWNER_ID)).toBe(false)
})

test('F50-AC30: Given an author who stopped translation, When she allows it, Then the response and stored setting show it is allowed', async () => {
  await setTranslationAllowed(env.DB, OWNER_ID, false, 1)
  const result = await post({ allowed: '1' })
  expect(result.status).toBe(200)
  expect(await result.json()).toEqual({ allowed: true })
  expect(await readTranslationAllowed(env.DB, OWNER_ID)).toBe(true)
})

test('F50-AC30: Given a signed-out visitor, When they stop translation, Then sign-in is required and settings stay unchanged', async () => {
  const result = await post({ allowed: '0' }, '')
  expect(result.status).toBe(401)
  expect(await result.json()).toEqual({ error: 'unauthorized' })
  expect(await readTranslationAllowed(env.DB, OWNER_ID)).toBe(true)
})

test('F50-AC30: Given Alice is signed in, When she includes Bob’s ID in her form, Then only Alice stops translation', async () => {
  const result = await post({ allowed: '0', user_id: INVITED_ID })
  expect(await result.json()).toEqual({ allowed: false })
  expect(await readTranslationAllowed(env.DB, OWNER_ID)).toBe(false)
  expect(await readTranslationAllowed(env.DB, INVITED_ID)).toBe(true)
})

test.each(['2', '', undefined])(
  'Given an invalid or missing value %s, When the author submits it, Then the request is rejected and the setting stays unchanged',
  async (allowed) => {
    const result = await post(allowed === undefined ? {} : { allowed })
    expect(result.status).toBe(400)
    expect(await result.json()).toEqual({ error: 'invalid_preference' })
    expect(await readTranslationAllowed(env.DB, OWNER_ID)).toBe(true)
  },
)

test.each([
  { stopped: false, state: 'true' },
  { stopped: true, state: 'false' },
])(
  'F50-AC29: Given an author with opt-out set to $stopped, When she opens settings, Then the switch of the translation section is on: $state',
  async ({ stopped, state }) => {
    if (stopped) await setTranslationAllowed(env.DB, OWNER_ID, false, 1)
    const result = await server.fetch(
      new Request(new URL('/settings/language?lang=ja', TEST_ORIGIN), {
        headers: { Cookie: alice },
      }),
      env,
    )
    expect(result.status).toBe(200)
    const section =
      /<section\b[^>]*id="translation"[^>]*>([\s\S]*?)<\/section>/.exec(
        await result.text(),
      )?.[1]
    expect(section).toContain('<h2>自動翻訳</h2>')
    expect(section).toMatch(
      new RegExp(`<button role="switch" aria-checked="${state}"`),
    )
    expect(section).toMatch(
      /<label for="allow-translation"[^>]*>[\s\S]*自分のスライドを自動翻訳する/,
    )
  },
)
