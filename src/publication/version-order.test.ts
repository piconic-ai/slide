import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import { applyMigrations } from '../db/test-migrations'
import { readNewestVersion } from '../articles/embed-store'
import { readNewestUpload } from '../mcp/slides-store'
import { chooseOwnerView } from '../preview/owner-view'
import { readOwnerDeck } from '../preview/owner-view-store'
import { readLatestReady, readPointedVersion } from './store'
import { OWNER_ID, resetTables, seedDeck, seedDeployment } from './test-support'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB

beforeAll(() => applyMigrations(db))
beforeEach(async () => {
  await resetTables(db)
  await seedDeck(db, 'talk')
})
afterAll(() => platform.dispose())

test('F02-AC49: Given versions received in the same second, When the newest is read, Then it is the one put in last, whatever their random IDs', async () => {
  // seedDeployment gives every version ready_at 1 and a random ID, so an
  // order decided by ID would pick the last one only once in a while.
  const ids: string[] = []
  for (let index = 0; index < 24; index++)
    ids.push(await seedDeployment(db, 'talk'))

  const latest = await readLatestReady(db, 'talk')

  expect(latest?.deploymentId).toBe(ids.at(-1))
})

test('F02-AC49: Given a slide with versions of the same second and none public, When its author opens the viewer, Then it shows the one put in last, as their list does', async () => {
  const ids: string[] = []
  for (let index = 0; index < 24; index++)
    ids.push(await seedDeployment(db, 'talk'))

  const deck = await readOwnerDeck(db, {
    ownerUserId: OWNER_ID,
    slug: 'talk',
    requested: null,
  })

  expect(
    chooseOwnerView({ kind: 'draft' }, deck?.versions ?? [], null),
  ).toEqual({ kind: 'draft', deploymentId: ids.at(-1) })
})

test('F02-AC49: Given uploads begun in the same second, When an agent asks for the newest, Then it is the one put in last', async () => {
  const ids: string[] = []
  for (let index = 0; index < 24; index++)
    ids.push(await seedDeployment(db, 'talk'))

  expect((await readNewestUpload(db, 'talk'))?.id).toBe(ids.at(-1))
})

test('F02-AC49, F26-AC109: Given versions received in the same second, When the preview of an article takes the newest, Then it is the one put in last', async () => {
  const ids: string[] = []
  for (let index = 0; index < 24; index++)
    ids.push(await seedDeployment(db, 'talk'))

  expect((await readNewestVersion(db, 'talk'))?.id).toBe(ids.at(-1))
})

test('F02-AC49: Given two versions of the same second, When each is read as the one the publication points at, Then the later one carries a greater order than the earlier', async () => {
  const first = await seedDeployment(db, 'talk')
  const second = await seedDeployment(db, 'talk')

  const a = await readPointedVersion(db, 'talk', first)
  const b = await readPointedVersion(db, 'talk', second)

  expect(a?.readyAt).toBe(b?.readyAt)
  expect(b!.order).toBeGreaterThan(a!.order)
})
