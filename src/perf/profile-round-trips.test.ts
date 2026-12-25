import { afterAll, expect, it } from 'vitest'
import { applyMigrations } from '../db/test-migrations'
import { placeFiles, publish } from '../exports/test-upload'
import { signIn, TEST_ORIGIN, testEnv } from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'
import { countRounds } from './test-rounds'

const platform = await getPlatformProxy<Env>({ persist: false })
const database = platform.env.DB
await applyMigrations(database)
afterAll(() => platform.dispose())

const baseEnv = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env

it('Given a public profile, When an anonymous reader opens it, Then it takes at most 2 serial D1 rounds', async () => {
  const member = await signIn(baseEnv, 'alice')
  const { slug, deploymentId } = await placeFiles(baseEnv, member, {
    'index.html': '<!doctype html><title>Talk</title><h1>Talk</h1>',
  })
  await publish(database, slug, deploymentId)

  const { response, rounds, trips } = await countRounds(
    baseEnv,
    new Request(`${TEST_ORIGIN}/@alice`),
  )

  expect(response.status).toBe(200)
  expect(rounds).toBeLessThanOrEqual(2)
  expect(trips).toBeLessThanOrEqual(11)
}, 120_000)
