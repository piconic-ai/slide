import { expect, vi } from 'vitest'
import server from '../app/routes'
import { delaying } from './test-latency'

/**
 * Counts how many times a request waits for D1, one wait after another: the
 * calls that are on their way together are one round. Only D1 takes part.
 */
export async function countRounds(
  env: Env,
  request: Request,
  ctx?: ExecutionContext,
) {
  let rounds = 0
  const pending: (() => void)[] = []
  const delay = { ms: 1, jitterMs: 0 }
  const delayed = delaying(env, {
    delays: { primary: delay, replica: delay, r2: delay },
    seed: 'rounds',
    wait: (_ms) => new Promise<void>((resolve) => pending.push(resolve)),
    now: () => rounds,
  })
  const response = Promise.resolve(
    server.fetch(request, { ...env, DB: delayed.env.DB }, ctx),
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
  return {
    response: await response,
    rounds,
    trips: delayed.trips.filter((trip) => trip.kind === 'd1').length,
  }
}
