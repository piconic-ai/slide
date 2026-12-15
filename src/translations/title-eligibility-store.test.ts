import { afterAll, beforeAll, expect, test } from 'vitest'
import { counting } from '../cost/test-counting'
import { applyMigrations } from '../db/test-migrations'
import {
  seedDeck,
  seedDeployment,
  seedPublic,
} from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'
import { setTranslationAllowed } from './author-setting-store'
import { readTitleEligibility } from './title-eligibility-store'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB

beforeAll(async () => {
  await applyMigrations(db)
  await db
    .prepare(
      `INSERT INTO accounts (user_id, handle, created_at)
       VALUES ('a', 'alice', 1), ('b', 'bob', 1), ('c', 'carol', 1)`,
    )
    .run()
})
afterAll(() => platform.dispose())

test('F50-AC142 F50-AC144: Given duplicate versions and an opted-out author, When checked together, Then each version has its own permission in one query', async () => {
  const first = await seedPublic(db, 'first', 1, 'First', 'a')
  const second = await seedPublic(db, 'second', 1, 'Second', 'b')
  await setTranslationAllowed(db, 'b', false, 2)
  const counted = counting(platform.env)
  try {
    const ids = [first, second, first]
    expect(await readTitleEligibility(counted.env.DB, ids)).toEqual(
      new Map([
        [first, true],
        [second, false],
      ]),
    )
    expect(counted.log).toHaveLength(1)
  } finally {
    counted.restore()
  }
})

test('F50-AC142: Given a paused deck, a draft and a noncurrent version, When checked, Then only the current public version is returned', async () => {
  const paused = await seedPublic(db, 'paused', 1, 'Paused', 'a')
  await db
    .prepare(
      `UPDATE decks SET paused_at = 2, resume_deployment_id = public_deployment_id,
       public_deployment_id = NULL WHERE id = 'paused'`,
    )
    .run()
  await seedDeck(db, 'draft', 'a')
  const draft = await seedDeployment(db, 'draft')
  const current = await seedPublic(db, 'live', 1, 'Live', 'a')
  const other = await seedDeployment(db, 'live')
  const ids = [paused, draft, current, other, 'missing']
  expect(await readTitleEligibility(db, ids)).toEqual(
    new Map([[current, true]]),
  )
})

test('F50-AC142: Given a hidden deck and a suspended owner, When checked, Then neither version is returned', async () => {
  const hidden = await seedPublic(db, 'hidden', 1, 'Hidden', 'a')
  const suspended = await seedPublic(db, 'suspended', 1, 'Suspended', 'c')
  await db.batch([
    db.prepare(
      `UPDATE decks SET hidden_at = 2, hidden_reason = 'review', hidden_by = 'op'
       WHERE id = 'hidden'`,
    ),
    db.prepare(
      `INSERT INTO suspensions (user_id, reason, suspended_at, suspended_by)
       VALUES ('c', 'review', 2, 'op')`,
    ),
  ])
  expect(await readTitleEligibility(db, [hidden, suspended])).toEqual(new Map())
})

test('F50-AC144: Given no versions, When checked, Then the map is empty without a query', async () => {
  const counted = counting(platform.env)
  try {
    expect(await readTitleEligibility(counted.env.DB, [])).toEqual(new Map())
    expect(counted.log).toHaveLength(0)
  } finally {
    counted.restore()
  }
})

test('F50-AC144: Given 50 communities with four distinct cards each, When checked, Then one query covers all 200 versions', async () => {
  const ids = Array.from({ length: 200 }, (_, i) => `version-${i}`)
  const json = JSON.stringify(ids)
  await db.batch([
    db
      .prepare(
        `INSERT INTO decks (id, slug, owner_user_id, created_at)
         SELECT value, value, 'a', 1 FROM json_each(?)`,
      )
      .bind(json),
    db
      .prepare(
        `INSERT INTO deployments
         (id, idempotency_key, inventory_digest, source, state, total_bytes,
          token_hash, created_at, expires_at, credential_expires_at, ready_at, deck_id)
         SELECT value, value, 'g', 'browser', 'ready', 1, 'h', 1, 2, 2, 1, value
         FROM json_each(?)`,
      )
      .bind(json),
    db
      .prepare(
        `UPDATE decks SET public_deployment_id = id, first_published_at = 1
         WHERE id IN (SELECT value FROM json_each(?))`,
      )
      .bind(json),
  ])
  const counted = counting(platform.env)
  try {
    const result = await readTitleEligibility(counted.env.DB, ids)
    expect(result).toEqual(new Map(ids.map((id) => [id, true])))
    expect(counted.log).toHaveLength(1)
  } finally {
    counted.restore()
  }
})
