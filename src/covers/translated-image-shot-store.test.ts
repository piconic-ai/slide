import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeEach, expect, test, vi } from 'vitest'
import { decks, deployments, suspensions, translationUsage } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  OWNER_ID,
  resetTables,
  seedDeployment,
  seedPublic,
} from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'
import { setTranslationAllowed } from '../translations/author-setting-store'
import { MIN_CHARS_PER_PAGE, type Reservation } from '../translations/limits'
import {
  translatedImageShotEligibility,
  hasShotBudget,
} from './translated-image-shot-store'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const orm = drizzle(db)
await applyMigrations(db)
beforeEach(() => resetTables(db))
afterAll(() => platform.dispose())

const seed = () => seedPublic(db, 'talk', 1, 'Talk')
const check = (deploymentId: string) =>
  translatedImageShotEligibility(db, { kind: 'cover', deploymentId })

test('F50-AC239: Given a public cover, When checked, Then it is eligible with its owner and deck IDs', async () => {
  const id = await seed()
  await setTranslationAllowed(db, 'other', false, 2)
  expect(await check(id)).toEqual({
    eligibility: 'eligible',
    deckId: 'talk',
    ownerUserId: OWNER_ID,
  })
})

test('F50-AC239: Given the uppercase spelling of a public deployment ID, When checked, Then it is not found, as the original cover route does', async () => {
  // A random UUID can contain only digits and hyphens.
  using uuid = vi.spyOn(crypto, 'randomUUID')
  uuid.mockReturnValueOnce('abcdef01-2345-4678-9abc-def012345678')
  const id = await seed()
  expect(await check(id.toUpperCase())).toEqual({ eligibility: 'not-found' })
})

test('F50-AC239: Given a missing deployment, When checked, Then it is not found', async () => {
  await seed()
  expect(await check(crypto.randomUUID())).toEqual({ eligibility: 'not-found' })
})

test.each([
  [
    'an unready deployment',
    () => orm.update(deployments).set({ state: 'uploading', ready_at: null }),
  ],
  [
    'a replaced deployment',
    async () =>
      orm
        .update(decks)
        .set({ public_deployment_id: await seedDeployment(db, 'talk') }),
  ],
  [
    'a suspended author',
    () =>
      orm.insert(suspensions).values({
        user_id: OWNER_ID,
        reason: 'abuse',
        suspended_at: 2,
        suspended_by: 'op',
      }),
  ],
] as const)(
  'F50-AC239: Given %s, When checked, Then the cover is not found',
  async (_, change) => {
    const id = await seed()
    await change()
    expect(await check(id)).toEqual({ eligibility: 'not-found' })
  },
)

test.each([true, false])(
  'F50-AC239: Given translation allowed=%s, When hidden or unpublished, Then the cover is not found regardless of permission',
  async (allowed) => {
    const id = await seed()
    await setTranslationAllowed(db, OWNER_ID, allowed, 2)
    await orm
      .update(decks)
      .set({ hidden_at: 3, hidden_by: 'op', hidden_reason: 'abuse' })
    expect(await check(id)).toEqual({ eligibility: 'not-found' })
    await orm.update(decks).set({
      hidden_at: null,
      hidden_by: null,
      hidden_reason: null,
      public_deployment_id: null,
    })
    expect(await check(id)).toEqual({ eligibility: 'not-found' })
  },
)

test('F50-AC239: Given a public cover, When its author opts out, Then translation is denied', async () => {
  const id = await seed()
  await setTranslationAllowed(db, OWNER_ID, false, 2)
  expect(await check(id)).toEqual({ eligibility: 'denied' })
})

test.each([true, false])(
  'F50-AC249: Given an author cover and translation allowed=%s, When checked, Then the English cover is not found',
  async (allowed) => {
    const id = await seed()
    await orm.update(deployments).set({ cover_path: 'cover.jpg' })
    await setTranslationAllowed(db, OWNER_ID, allowed, 2)
    expect(await check(id)).toEqual({ eligibility: 'not-found' })
  },
)

const minimum: Reservation = {
  ownerUserId: OWNER_ID,
  chars: MIN_CHARS_PER_PAGE,
  now: 200,
  monthStart: 100,
  monthlyChars: 1000,
  authorMonthlyChars: 500,
  windowStart: 190,
  pagesPerWindow: 2,
}
const usage = (owner_user_id: string, chars: number, created_at: number) =>
  orm.insert(translationUsage).values({ owner_user_id, chars, created_at })

test.each([
  ['global', 'other', minimum.monthlyChars],
  ['author', OWNER_ID, minimum.authorMonthlyChars],
] as const)(
  'F50-AC258: Given exactly the minimum left in the %s monthly budget, When one more character is spent, Then the check changes from true to false without reserving',
  async (_, owner, cap) => {
    await usage(owner, cap - minimum.chars, minimum.monthStart)
    expect(await orm.$count(translationUsage)).toBe(1)
    expect(await hasShotBudget(db, minimum)).toBe(true)
    expect(await orm.$count(translationUsage)).toBe(1)
    await usage(owner, 1, minimum.monthStart)
    expect(await hasShotBudget(db, minimum)).toBe(false)
    expect(await orm.$count(translationUsage)).toBe(2)
  },
)

test('F50-AC258: Given one author slot left, When the window fills, Then the check changes from true to false', async () => {
  await usage('other', 100, minimum.now)
  await usage(OWNER_ID, 100, minimum.windowStart + 1)
  expect(await hasShotBudget(db, minimum)).toBe(true)
  await usage(OWNER_ID, 100, minimum.now)
  expect(await hasShotBudget(db, minimum)).toBe(false)
})

test('F50-AC258: Given an empty ledger, When previous-month and window-start rows are added, Then the last slot remains available', async () => {
  const last = { ...minimum, pagesPerWindow: 1 }
  expect(await hasShotBudget(db, last)).toBe(true)
  await usage(OWNER_ID, minimum.monthlyChars, minimum.monthStart - 1)
  await usage(OWNER_ID, 100, minimum.windowStart)
  expect(await hasShotBudget(db, last)).toBe(true)
})
