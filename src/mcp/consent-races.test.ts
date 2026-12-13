import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import { mcpCodes, mcpGrants } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { OWNER_ID, signIn, testEnv } from '../publication/test-support'
import { hashToken } from './authorization'
import {
  answerConsent,
  authorizationFields,
  openConsentForm,
  REDIRECT_URI,
  registerClient,
  requestToken,
  VERIFIER,
  type Tokens,
} from './test-connect'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = drizzle(platform.env.DB)
const env = testEnv(platform.env)
let cookie = ''

beforeAll(async () => {
  await applyMigrations(platform.env.DB)
  cookie = await signIn(env, 'alice')
})
afterAll(() => platform.dispose())

async function allow(clientId: string, scope: string) {
  const response = await answerConsent(
    env,
    cookie,
    await authorizationFields(clientId, { scope }),
  )
  expect(response.status).toBe(303)
  return new URL(response.headers.get('location')!).searchParams.get('code')!
}

const exchange = (clientId: string, code: string) =>
  requestToken(env, {
    grant_type: 'authorization_code',
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    code_verifier: VERIFIER,
    code,
  })

async function uploadConnection() {
  const clientId = await registerClient(env)
  expect(
    (await exchange(clientId, await allow(clientId, 'slides:upload'))).status,
  ).toBe(200)
  return clientId
}

test.each(['first connection', 'additional consent'])(
  'Given two codes for the same %s, When exchanged concurrently, Then one succeeds and its permissions are kept',
  async (stage) => {
    const clientId =
      stage === 'first connection'
        ? await registerClient(env)
        : await uploadConnection()
    const exportCode = await allow(clientId, 'slides:upload slides:export')
    const communityCode = await allow(
      clientId,
      'slides:upload communities:external-talks',
    )
    const results = await Promise.all([
      exchange(clientId, exportCode),
      exchange(clientId, communityCode),
    ])
    expect(results.map((r) => r.status).sort()).toEqual([200, 400])
    expect(await results.find((r) => r.status === 400)!.json()).toEqual({
      error: 'invalid_grant',
    })
    const winner = (await results
      .find((r) => r.status === 200)!
      .json()) as Tokens
    expect(
      await db
        .select({ scope: mcpGrants.scope })
        .from(mcpGrants)
        .where(eq(mcpGrants.client_id, clientId)),
    ).toEqual([{ scope: winner.scope }])
  },
)

test.each(['revoked', 'expired'])(
  'Given a code for additional permissions, When its previous connection is %s before exchange, Then it cannot bring that connection back',
  async (reason) => {
    const clientId = await uploadConnection()
    const code = await allow(clientId, 'slides:upload slides:export')
    const client = eq(mcpGrants.client_id, clientId)
    if (reason === 'revoked') await db.delete(mcpGrants).where(client)
    else await db.update(mcpGrants).set({ refresh_expires_at: 0 }).where(client)
    const response = await exchange(clientId, code)
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'invalid_grant' })
  },
)

test('Given an open community consent form, When export is added first, Then the author sees all current permissions before granting community access', async () => {
  const clientId = await uploadConnection()
  const fields = await authorizationFields(clientId, {
    scope: 'communities:external-talks',
  })
  const stale = await openConsentForm(env, cookie, fields)
  expect(stale.html).toMatch(
    /許可済みの操作[\s\S]*?あなたのスライドを置く、差し替える/,
  )
  const exportResponse = await exchange(
    clientId,
    await allow(clientId, 'slides:export'),
  )
  expect(await exportResponse.json()).toMatchObject({
    scope: 'slides:upload slides:export',
  })
  const response = await stale.answer('allow')
  expect(response.status).toBe(200)
  expect(response.headers.get('location')).toBeNull()
  const html = await response.text()
  expect(html).toMatch(
    /今回、追加で許可する操作[\s\S]*?管理者またはモデレーターを務めるコミュニティの外部スライド/,
  )
  expect(html).toMatch(
    /許可済みの操作[\s\S]*?あなたのスライドを置く、差し替える[\s\S]*?自分のスライド、記事、付箋\(自分のメモ\)を読み、取り出す/,
  )
  const granted = await exchange(
    clientId,
    await allow(clientId, 'communities:external-talks'),
  )
  expect(await granted.json()).toMatchObject({
    scope: 'slides:upload slides:export communities:external-talks',
  })
})

test('Given a code from an older release, When a new connection has been authorized, Then exchanging the old code leaves the current grant intact', async () => {
  const clientId = await uploadConnection()
  const code = 'legacy-code'
  await db.insert(mcpCodes).values({
    code_hash: await hashToken(code),
    client_id: clientId,
    owner_user_id: OWNER_ID,
    redirect_uri: REDIRECT_URI,
    code_challenge: await hashToken(VERIFIER),
    expires_at: Math.floor(Date.now() / 1000) + 60,
  })
  const newer = await exchange(clientId, await allow(clientId, 'slides:export'))
  expect(((await newer.json()) as Tokens).scope).toBe(
    'slides:upload slides:export',
  )
  const response = await exchange(clientId, code)
  expect(await response.json()).toEqual({ error: 'invalid_grant' })
  const current = await db
    .select({ scope: mcpGrants.scope })
    .from(mcpGrants)
    .where(eq(mcpGrants.client_id, clientId))
  expect(current).toEqual([{ scope: 'slides:upload slides:export' }])
})
