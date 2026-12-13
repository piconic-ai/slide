import { afterAll, beforeAll, expect, test } from 'vitest'
import { applyMigrations } from '../db/test-migrations'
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
