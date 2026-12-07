import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from 'wrangler'
import server from '../app/routes'
import { authorshipDisputes, suspensions } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  seedDeck,
  signIn,
  testEnv,
  TEST_ORIGIN,
  withInvited,
} from '../publication/test-support'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = withInvited(testEnv(platform.env))
const db = drizzle(env.DB)
let author = ''
let claimant = ''
let other = ''
const target = '/reports/authorship/draft-doc'
const send = (
  path: string,
  cookie = '',
  method = 'GET',
  origin = TEST_ORIGIN,
  environment = env,
) =>
  server.fetch(
    new Request(TEST_ORIGIN + path, {
      method,
      headers: {
        Cookie: cookie,
        ...(method === 'POST' ? { Origin: origin } : {}),
        'CF-Connecting-IP': '192.0.2.2',
      },
      body: method === 'POST' ? new URLSearchParams() : undefined,
    }),
    environment,
  )

beforeAll(async () => {
  await applyMigrations(env.DB)
  author = await signIn(env, 'alice')
  claimant = await signIn(env, 'bob', { id: 'claimant' })
  other = await signIn(env, 'carol', { id: 'other' })
  await seedDeck(env.DB, 'draft-doc')
  await env.DB.prepare(
    'INSERT INTO external_slides(deck_id,source_url,normalized_url,title) VALUES (?,?,?,?)',
  )
    .bind(
      'draft-doc',
      'https://private.example/a',
      'https://private.example/a',
      'Private presentation',
    )
    .run()
})
afterAll(() => platform.dispose())

test('F47-AC23: Given an unlisted registration, When anonymous, original owner, missing target and foreign-origin posts reach the dispute form, Then no claim is created', async () => {
  const signin = await send(target)
  expect(signin.status, await signin.clone().text()).toBe(401)
  expect(await signin.text()).toContain(encodeURIComponent(target))
  expect((await send(target, author, 'POST')).status).toBe(404)
  expect((await send(target + '-unknown', claimant, 'POST')).status).toBe(404)
  expect(
    (await send(target, claimant, 'POST', 'https://unrelated.example')).status,
  ).toBe(403)
  const limited = {
    ...env,
    MANAGEMENT_RATE_LIMITER: { limit: async () => ({ success: false }) },
  } as unknown as Env
  expect(
    (await send(target, claimant, 'POST', TEST_ORIGIN, limited)).status,
  ).toBe(429)
  expect(await db.select().from(authorshipDisputes)).toEqual([])
})

test('F47-AC23, F47-AC24: Given a private registration, When two people dispute it and one retries, Then each sees only their stable code without private slide details', async () => {
  const start = await send(target, claimant)
  expect(await start.text()).not.toContain('Private presentation')
  for (const cookie of [claimant, claimant, other]) {
    const submitted = await send(target, cookie, 'POST')
    expect(submitted.status).toBe(303)
    expect(submitted.headers.get('location')).toBe(target)
  }
  const rows = await db.select().from(authorshipDisputes)
  expect(rows).toHaveLength(2)
  for (const [id, cookie] of [
    ['claimant', claimant],
    ['other', other],
  ]) {
    const mine = rows.find((row) => row.claimant_user_id === id)!
    const theirs = rows.find((row) => row.claimant_user_id !== id)!
    const receipt = await send(target, cookie)
    expect(receipt.headers.get('cache-control')).toContain('no-store')
    const body = await receipt.text()
    expect(body).toContain(mine.verification_code)
    expect(body).not.toContain(theirs.verification_code)
    expect(body).not.toContain('private.example')
    expect(body).not.toContain('Private presentation')
    expect(body).not.toMatch(/(?:alice|bob|carol)@/i)
    expect(body).toContain('確認コードを、配布元の資料の説明文か資料のページに')
  }
})

test('F47-AC24, F47-AC48: Given a received dispute, When the claimant opens the receipt in Japanese and English, Then it says what happens next without the private source', async () => {
  for (const [lang, phrases] of [
    [
      'ja',
      [
        'このあとのこと',
        '配布元のページに確認コードが載っているかを確かめます',
        'コードを消さないでください',
        'いまの登録が削除され',
        'もう一度登録すると、案内からこの画面に戻れます',
      ],
    ],
    [
      'en',
      [
        'What happens next',
        'checks that the code appears on the original page',
        'Keep the code there until the check is done',
        'the current registration is deleted',
        'brings you back here',
      ],
    ],
  ] as const) {
    const receipt = await server.fetch(
      new Request(TEST_ORIGIN + target, {
        headers: { Cookie: claimant, 'Accept-Language': lang },
      }),
      env,
    )
    expect(receipt.status).toBe(200)
    const body = await receipt.text()
    for (const phrase of phrases) expect(body, lang).toContain(phrase)
    expect(body).not.toContain('private.example')
    expect(body).not.toContain('Private presentation')
  }
})

test('F47-AC23: Given a published external slide, When a reader opens more actions, Then its authorship link leads to the original registration', async () => {
  await env.DB.prepare(
    'UPDATE external_slides SET published_at=1, frame_refusal=? WHERE deck_id=?',
  )
    .bind('x-frame-options', 'draft-doc')
    .run()
  const view = await send('/@alice/private.example/a')
  expect(view.status).toBe(200)
  expect(await view.text()).toMatch(
    /<details[^>]*>[\s\S]*?href="\/reports\/authorship\/draft-doc"/,
  )
  const owned = await send('/@alice/private.example/a', author)
  expect(await owned.text()).not.toContain('href="' + target + '"')
  const form = await send(target, other)
  expect(form.status).toBe(200)
})

test('F47-AC23: Given a suspended claimant or a deleted registration, When a dispute is submitted, Then the submission is refused', async () => {
  await db.insert(suspensions).values({
    user_id: 'claimant',
    reason: 'operator hold',
    suspended_at: 12,
    suspended_by: 'operator',
  })
  expect((await send(target, claimant, 'POST')).status).toBe(403)
  await env.DB.prepare('UPDATE decks SET deleted_at=13 WHERE id=?')
    .bind('draft-doc')
    .run()
  expect((await send(target, other, 'POST')).status).toBe(404)
})
