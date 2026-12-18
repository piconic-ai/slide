import { afterAll, expect, it, vi } from 'vitest'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
import { placeFiles, publish } from '../exports/test-upload'
import { signIn, TEST_ORIGIN, testEnv } from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'
import { delaying } from './test-latency'

const platform = await getPlatformProxy<Env>({ persist: false })
const database = platform.env.DB
await applyMigrations(database)
afterAll(() => platform.dispose())

const baseEnv = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env

it('PERF-AC5: Given a public profile, When an anonymous reader opens it, Then it takes at most 4 serial D1 rounds', async () => {
  const member = await signIn(baseEnv, 'alice')
  const { slug, deploymentId } = await placeFiles(baseEnv, member, {
    'index.html': '<!doctype html><title>Talk</title><h1>Talk</h1>',
  })
  await publish(database, slug, deploymentId)

  let rounds = 0
  const pending: (() => void)[] = []
  const delay = { ms: 1, jitterMs: 0 }
  const { env, trips } = delaying(baseEnv, {
    delays: { primary: delay, replica: delay, r2: delay },
    seed: 'profile',
    wait: (_ms) => new Promise<void>((resolve) => pending.push(resolve)),
    now: () => rounds,
  })

  // Only D1 participates in the round count.
  const request = new Request(`${TEST_ORIGIN}/@alice`)
  const response = Promise.resolve(
    server.fetch(request, { ...baseEnv, DB: env.DB }),
  )
  let done = false
  const finish = () => {
    done = true
  }
  response.then(finish, finish)
  while (!done) {
    await vi.waitFor(() => expect(done || pending.length > 0).toBe(true), {
      interval: 1,
    })
    if (done) break
    rounds++
    for (const release of pending.splice(0)) release()
  }

  expect((await response).status).toBe(200)
  expect(rounds).toBeLessThanOrEqual(4)
  expect(trips.filter((trip) => trip.kind === 'd1').length).toBeLessThanOrEqual(
    11,
  )
}, 120_000)
