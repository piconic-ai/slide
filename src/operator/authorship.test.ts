import { drizzle } from 'drizzle-orm/d1'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import {
  accounts,
  articles,
  authorshipDisputes,
  decks,
  relatedLinks,
} from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { markDeckDeleted } from '../decks/deletion-store'
import { parseRegistration } from '../external-slides/registration'
import { registerExternalSlide } from '../external-slides/registration-store'
import { resetTables, testEnv } from '../publication/test-support'
import { ACCESS_TOKEN_HEADER } from './access'
import { accessTeam, AUDIENCE, OPERATOR_ORIGIN, TEAM } from './test-support'

const team = await accessTeam()
vi.mock('./access-client', () => ({ accessKeys: () => team.keys }))
const platform = await getPlatformProxy<Env>({ persist: false })
const env = {
  ...testEnv(platform.env),
  OPERATOR_ORIGIN,
  ACCESS_TEAM_DOMAIN: TEAM,
  ACCESS_AUD: AUDIENCE,
} as unknown as Env
const db = drizzle(env.DB)
const source = 'https://talks.example/keynote'
let originalId: string
let token: string
const register = async (owner: string) => {
  const registration = parseRegistration(source)
  if (!registration.ok) throw Error('Invalid fixture URL')
  return registerExternalSlide(env.DB, registration.value, {
    owner,
    now: 10,
    startsPerDay: 50,
    cap: null,
  })
}
beforeAll(async () => {
  await applyMigrations(env.DB)
  token = await team.sign()
})
beforeEach(async () => {
  await resetTables(env.DB)
  await db.insert(accounts).values(
    ['speaker', 'claimant', 'second', 'unasked'].map((handle) => ({
      user_id: handle,
      handle,
      created_at: 1,
    })),
  )
  const registered = await register('speaker')
  if (registered.kind !== 'created')
    throw Error('Could not seed original registration')
  originalId = registered.id
  await db.insert(articles).values({
    deck_id: originalId,
    body: 'Original article',
    created_at: 1,
    updated_at: 1,
  })
  await db.insert(authorshipDisputes).values(
    ['claimant', 'second', 'unasked'].map((id) => ({
      id,
      deck_id: originalId,
      claimant_user_id: id,
      verification_code: 'verify-' + id,
      created_at: 1,
      // Only the first two asked the operator to check (F47-AC55).
      requested_at: id === 'unasked' ? null : 2,
    })),
  )
})
afterAll(() => platform.dispose())

const post = (
  id: string,
  decision: string,
  options: { origin?: string; target?: string; token?: string } = {},
) =>
  server.fetch(
    new Request(
      (options.target ?? OPERATOR_ORIGIN) + '/authorship-disputes/' + id,
      {
        method: 'POST',
        headers: {
          Origin: options.origin ?? OPERATOR_ORIGIN,
          [ACCESS_TOKEN_HEADER]: options.token ?? token,
        },
        body: new URLSearchParams({ decision }),
      },
    ),
    env,
  )

const result = async (id: string, decision: string) =>
  (await post(id, decision)).headers.get('Location')
const status = async (id: string) =>
  (
    await db
      .select()
      .from(authorshipDisputes)
      .where(eq(authorshipDisputes.id, id))
      .get()
  )?.status

test('F47-AC55: Given two claims asked to be checked and one only issued, When the operator opens the report list, Then each asked source, registrant, claimant and verification code is visible only with Access', async () => {
  const html = await (
    await server.fetch(
      new Request(OPERATOR_ORIGIN, {
        headers: { [ACCESS_TOKEN_HEADER]: token },
      }),
      env,
    )
  ).text()
  for (const text of [
    source,
    '@speaker',
    '@claimant',
    '@second',
    'verify-claimant',
    'verify-second',
    '認めて元の登録を削除する',
    '退ける',
  ])
    expect(html).toContain(text)
  expect(html).toContain('作者からの異議申し立て（2 件）')
  for (const text of ['@unasked', 'verify-unasked'])
    expect(html).not.toContain(text)
  const denied = await server.fetch(new Request(OPERATOR_ORIGIN), env)
  expect(denied.status).toBe(404)
  expect(await denied.text()).not.toContain('verify-claimant')
})

test('F47-AC25: Given competing claims, When the operator accepts one, Then the original slide, article and links disappear and the claimant can register the URL', async () => {
  expect(await result('claimant', 'accepted')).toBe('/?result=dispute_decided')
  expect(await status('claimant')).toBe('accepted')
  expect(await status('second')).toBe('rejected')
  expect(await db.$count(articles, eq(articles.deck_id, originalId))).toBe(0)
  expect(
    await db.$count(relatedLinks, eq(relatedLinks.deck_id, originalId)),
  ).toBe(0)
  const replacement = await register('claimant')
  expect(replacement.kind).toBe('created')
  for (const id of ['claimant', 'second'])
    for (const decision of ['accepted', 'rejected'])
      expect(await result(id, decision)).toBe('/?result=dispute_unavailable')
  expect((await register('claimant')).kind).toBe('existing')
})

test.each(['accepted', 'rejected'])(
  'F47-AC55: Given a claim only issued, not asked to be checked, When the operator marks it %s, Then nothing changes',
  async (decision) => {
    expect(await result('unasked', decision)).toBe(
      '/?result=dispute_unavailable',
    )
    expect(await status('unasked')).toBe('pending')
    expect(await db.$count(articles, eq(articles.deck_id, originalId))).toBe(1)
  },
)

test('F47-AC26: Given a pending claim, When the operator rejects it, Then the original registration and content stay in place and the decision is final', async () => {
  expect(await result('claimant', 'rejected')).toBe('/?result=dispute_decided')
  expect(await status('second')).toBe('pending')
  for (const decision of ['accepted', 'rejected'])
    expect(await result('claimant', decision)).toBe(
      '/?result=dispute_unavailable',
    )
  expect(await db.$count(articles, eq(articles.deck_id, originalId))).toBe(1)
  expect(
    await db.$count(relatedLinks, eq(relatedLinks.deck_id, originalId)),
  ).toBe(1)
  expect((await register('claimant')).kind).toBe('claimed')
})

test('F47-AC25: Given an operator form opened before deletion and re-registration, When it is submitted, Then the new registration survives', async () => {
  await markDeckDeleted(env.DB, {
    deckId: originalId,
    ownerUserId: 'speaker',
    now: 20,
  })
  const replacement = await register('second')
  if (replacement.kind !== 'created')
    throw Error('Could not register replacement')
  expect(await result('claimant', 'accepted')).toBe(
    '/?result=dispute_unavailable',
  )
  expect(
    (await db.select().from(decks).where(eq(decks.id, replacement.id)).get())
      ?.deleted_at,
  ).toBeNull()
})

test.each(['accepted', 'rejected'])(
  'F47-AC25, F47-AC26: Given an untrusted operator request to mark a claim %s, When the request is sent, Then the claim stays pending',
  async (decision) => {
    expect((await post('claimant', decision, { token: '' })).status).toBe(404)
    expect(
      (
        await post('claimant', decision, {
          origin: 'https://elsewhere.example',
        })
      ).status,
    ).toBe(403)
    expect(
      (
        await post('claimant', decision, {
          target: env.PUBLIC_ORIGIN,
          origin: env.PUBLIC_ORIGIN,
        })
      ).status,
    ).toBe(404)
    expect(await status('claimant')).toBe('pending')
  },
)

test('F47-AC25: Given two pending claimants for one registration, When both approvals arrive together, Then exactly one is accepted and the URL is released once', async () => {
  const outcomes = await Promise.all(
    ['claimant', 'second'].map((id) => result(id, 'accepted')),
  )
  expect(outcomes.sort()).toEqual([
    '/?result=dispute_decided',
    '/?result=dispute_unavailable',
  ])
  expect(
    (await Promise.all([status('claimant'), status('second')])).sort(),
  ).toEqual(['accepted', 'rejected'])
  expect((await register('speaker')).kind).toBe('created')
})
