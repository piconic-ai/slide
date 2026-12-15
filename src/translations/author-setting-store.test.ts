import { afterAll, beforeAll, expect, test } from 'vitest'
import { applyMigrations } from '../db/test-migrations'
import { applyOperatorCommand } from '../publication/takedown-store'
import { seedDeck, seedPublic } from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'
import {
  readTranslationAllowed,
  setTranslationAllowed,
} from './author-setting-store'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB

beforeAll(() => applyMigrations(db))
afterAll(() => platform.dispose())

const rows = async () =>
  (await db.prepare('SELECT user_id FROM translation_opt_outs').all()).results

test('F50-AC29: Given an author who never set anything, When the setting is read, Then translation is allowed', async () => {
  expect(await readTranslationAllowed(db, 'nobody')).toBe(true)
})

test('F50-AC29: Given an author, When they stop and allow translation again, Then each change is saved', async () => {
  await setTranslationAllowed(db, 'alice', false, 10)
  expect(await readTranslationAllowed(db, 'alice')).toBe(false)
  await setTranslationAllowed(db, 'alice', true, 11)
  expect(await readTranslationAllowed(db, 'alice')).toBe(true)
  expect(await rows()).toEqual([])
})

test('F50-AC29: Given an author who already stopped translation, When they stop it again, Then there is still one row', async () => {
  await setTranslationAllowed(db, 'bob', false, 10)
  await setTranslationAllowed(db, 'bob', false, 20)
  expect(await rows()).toEqual([{ user_id: 'bob' }])
  await setTranslationAllowed(db, 'bob', true, 30)
})

test('F50-AC29: Given two authors, When one stops translation, Then the other is still translated', async () => {
  await setTranslationAllowed(db, 'carol', false, 10)
  expect(await readTranslationAllowed(db, 'carol')).toBe(false)
  expect(await readTranslationAllowed(db, 'dave')).toBe(true)
  await setTranslationAllowed(db, 'carol', true, 11)
})

async function generation() {
  const row = await db
    .prepare('SELECT sequence, token FROM public_home_generation WHERE id = 1')
    .first<{ sequence: number; token: string }>()
  if (!row) throw new Error('Missing home generation')
  return row
}

test('F50-AC152: Given only a draft and another author’s public deck, When translation is stopped and allowed again, Then the home generation stays unchanged', async () => {
  await seedDeck(db, 'draft', 'iris')
  await seedPublic(db, 'other', 1, 'Other', 'jane')
  const before = await generation()
  for (const allowed of [false, true]) {
    await setTranslationAllowed(db, 'iris', allowed, 10)
    expect(await readTranslationAllowed(db, 'iris')).toBe(allowed)
    expect(await generation()).toEqual(before)
  }
})

test('F50-AC152 F17-AC7: Given an author whose only public deck is hidden by an operator, When they stop and allow translation again, Then the setting changes without advancing the home generation', async () => {
  await seedPublic(db, 'hidden', 1, 'Hidden', 'kim')
  const result = await applyOperatorCommand(db, {
    deckId: 'hidden',
    command: { kind: 'hide', reason: 'fake sign-in page', operator: 'op' },
    now: 2,
  })
  expect(result.kind).toBe('applied')
  const before = await generation()
  for (const allowed of [false, true]) {
    await setTranslationAllowed(db, 'kim', allowed, 10)
    expect(await readTranslationAllowed(db, 'kim')).toBe(allowed)
    expect(await generation()).toEqual(before)
  }
})

test('F50-AC152: Given an author with a public deck, When they stop and allow translation again, Then each change advances the home generation once and replaces the token', async () => {
  await seedPublic(db, 'erin-deck', 1, 'Talk', 'erin')
  const before = await generation()
  await setTranslationAllowed(db, 'erin', false, 10)
  const stopped = await generation()
  expect(stopped.sequence).toBe(before.sequence + 1)
  expect(stopped.token).not.toBe(before.token)
  await setTranslationAllowed(db, 'erin', true, 11)
  const allowed = await generation()
  expect(allowed.sequence).toBe(stopped.sequence + 1)
  expect(allowed.token).not.toBe(stopped.token)
})

test('F50-AC152: Given a saved preference, When the author repeats either setting, Then the home generation stays unchanged', async () => {
  await seedPublic(db, 'fran-deck', 1, 'Talk', 'fran')
  for (const allowed of [false, true]) {
    await setTranslationAllowed(db, 'fran', allowed, 10)
    const before = await generation()
    await setTranslationAllowed(db, 'fran', allowed, 20)
    expect(await generation()).toEqual(before)
  }
})

test('F50-AC152: Given a rejected generation update, When the author stops translation, Then both the preference and the generation stay unchanged', async () => {
  await seedPublic(db, 'gail-deck', 1, 'Talk', 'gail')
  const before = await generation()
  await db
    .prepare(
      `ALTER TABLE public_home_generation
       ADD COLUMN test_guard INTEGER CHECK (sequence = ${before.sequence})`,
    )
    .run()
  try {
    await expect(setTranslationAllowed(db, 'gail', false, 10)).rejects.toThrow()
    expect(await readTranslationAllowed(db, 'gail')).toBe(true)
    expect(await generation()).toEqual(before)
  } finally {
    await db
      .prepare('ALTER TABLE public_home_generation DROP COLUMN test_guard')
      .run()
  }
})
