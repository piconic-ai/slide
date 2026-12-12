import type { Client } from '@modelcontextprotocol/client'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { decks, mcpGrants, suspensions } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  INVITED_ID,
  OWNER_ID,
  seedDeck,
  seedDeployment,
  seedPublic,
  signIn,
  testEnv,
  withInvited,
  TEST_ORIGIN,
} from '../publication/test-support'
import { callMcp, callTool, connectAgent, mcpClient } from './test-connect'

const platform = await getPlatformProxy<Env>({ persist: false })
const database = platform.env.DB
const db = drizzle(database)
const env = withInvited(testEnv(platform.env))
let publisher: Client
let cookie: string

beforeAll(async () => {
  await applyMigrations(database)
  cookie = await signIn(env, 'alice')
  await signIn(env, 'bob', { id: INVITED_ID })
  const { tokens } = await connectAgent(
    env,
    cookie,
    'Publisher',
    'slides:publish',
  )
  publisher = await mcpClient(env, tokens.access_token)
  await seedDeck(database, 'empty')
  await seedDeck(database, 'deleted')
  await seedDeck(database, 'other', INVITED_ID)
  await seedDeployment(database, 'other')
  await db.update(decks).set({ deleted_at: 10 }).where(eq(decks.id, 'deleted'))
})
afterAll(async () => {
  await publisher?.close()
  await platform.dispose()
})

const change = (slide: string, action: 'publish' | 'unpublish') =>
  callTool(publisher, 'save', { object: 'slide_publication', slide, action })

test.each(['other', 'deleted', 'missing'])(
  'F47-AC28: Given the URL name %s is unavailable to this author, When the agent requests either publication operation, Then both report the same unknown slide',
  async (slide) => {
    for (const action of ['publish', 'unpublish'] as const) {
      const result = await change(slide, action)
      expect(result.isError).toBe(true)
      expect(result.data.error).toBe('unknown_slide')
    }
  },
)

test('F47-AC29: Given a draft without a ready version, When the agent publishes it, Then it remains private and the reason names the missing version', async () => {
  expect((await change('empty', 'publish')).data.error).toBe('not_publishable')
  expect(
    (await server.fetch(new Request(TEST_ORIGIN + '/@alice/empty'), env))
      .status,
  ).toBe(404)
})

test('F47-AC29, F47-AC30: Given a public version and a newer upload, When the agent stops twice and resumes, Then it restores the previously public version', async () => {
  const original = await seedPublic(database, 'restored', 10, 'Original')
  await seedDeployment(database, 'restored')
  for (let i = 0; i < 2; i++)
    expect((await change('restored', 'unpublish')).data.state).toBe('draft')
  expect((await change('restored', 'publish')).data.state).toBe('public')
  const stored = await db
    .select({ published: decks.public_deployment_id, revision: decks.revision })
    .from(decks)
    .where(eq(decks.id, 'restored'))
    .get()
  expect(stored).toEqual({ published: original, revision: 2 })
})

test('F47-AC30: Given a management page open before MCP stops publication, When the page submits its earlier revision, Then it cannot make that version public again', async () => {
  const deploymentId = await seedPublic(database, 'stale-page', 10, 'Original')
  expect((await change('stale-page', 'unpublish')).data.state).toBe('draft')
  const response = await server.fetch(
    new Request(TEST_ORIGIN + '/api/slides/stale-page/publication', {
      method: 'POST',
      headers: {
        Cookie: cookie,
        Origin: TEST_ORIGIN,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        action: 'publish',
        deploymentId,
        expectedRevision: 0,
      }),
    }),
    env,
  )
  expect(response.status).toBe(409)
  expect(await response.json()).toMatchObject({ code: 'conflict' })
  expect(
    (await server.fetch(new Request(TEST_ORIGIN + '/@alice/stale-page'), env))
      .status,
  ).toBe(404)
})

test('F47-AC31: Given the owner revoked publication permission in settings, When the old token attempts either operation, Then both receive the bearer challenge', async () => {
  const { clientId, tokens } = await connectAgent(
    env,
    cookie,
    'Revoked publisher',
    'slides:publish',
  )
  const grant = await db
    .select({ id: mcpGrants.id })
    .from(mcpGrants)
    .where(eq(mcpGrants.client_id, clientId))
    .get()
  expect(grant).toBeDefined()
  const revoked = await server.fetch(
    new Request(TEST_ORIGIN + '/settings/agents/' + grant!.id + '/revoke', {
      method: 'POST',
      headers: { Cookie: cookie, Origin: TEST_ORIGIN },
      body: new URLSearchParams(),
    }),
    env,
  )
  expect(revoked.status).toBe(303)
  for (const action of ['publish', 'unpublish']) {
    const response = await callMcp(
      env,
      { Authorization: 'Bearer ' + tokens.access_token },
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'save',
          arguments: {
            payload: { object: 'slide_publication', slide: 'empty', action },
          },
        },
      },
    )
    expect(response.status).toBe(401)
    expect(response.headers.get('WWW-Authenticate')).toContain('Bearer')
  }
})

test('F47-AC31: Given a suspended author with an active publication grant, When the agent asks for either operation, Then eligibility prevents the change', async () => {
  await db.insert(suspensions).values({
    user_id: OWNER_ID,
    reason: 'phishing',
    suspended_at: 1,
    suspended_by: 'operator',
  })
  try {
    for (const action of ['publish', 'unpublish'] as const)
      expect((await change('empty', action)).data.error).toBe('not_allowed')
  } finally {
    await db.delete(suspensions).where(eq(suspensions.user_id, OWNER_ID))
  }
})

test('F47-AC29, F47-AC30: Given an external slide, When the agent publishes and stops it, Then the canonical address opens only while public', async () => {
  await seedDeck(database, 'external-source')
  await database
    .prepare(
      'INSERT INTO external_slides (deck_id,source_url,normalized_url,title,frame_refusal) VALUES (?,?,?,?,?)',
    )
    .bind(
      'external-source',
      'https://example.org/deck',
      'https://example.org/deck',
      'External deck',
      'x-frame-options',
    )
    .run()
  const address = TEST_ORIGIN + '/@alice/example.org/deck'
  for (const action of [
    'publish',
    'publish',
    'unpublish',
    'unpublish',
  ] as const) {
    const result = await change('external-source', action)
    const published = action === 'publish'
    expect(result.isError).toBe(false)
    expect(result.data.shareUrl).toBe(published ? address : null)
    expect(result.data.state).toBe(published ? 'public' : 'draft')
    expect((await server.fetch(new Request(address), env)).status).toBe(
      published ? 200 : 404,
    )
  }
})
