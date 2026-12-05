import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import { getPlatformProxy } from 'wrangler'
import server from '../app/routes'
import * as discovery from '../communities/external-oembed-client'
import { applyMigrations } from '../db/test-migrations'
import {
  seedDeck,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)
const source = 'https://talks.example/keynote'
const url = TEST_ORIGIN + '/@alice/talks.example/keynote'
beforeAll(async () => {
  await applyMigrations(env.DB)
  await signIn(env, 'alice')
  await seedDeck(env.DB, 'external-cover')
  await env.DB.prepare(
    'INSERT INTO external_slides (deck_id, source_url, normalized_url, title, published_at, frame_refusal) VALUES (?, ?, ?, ?, ?, ?)',
  )
    .bind('external-cover', source, source, 'Keynote', 1, 'x-frame-options')
    .run()
})
afterAll(() => platform.dispose())

test('F47-AC17: Given a published external slide, When readers open it before and after its OG image expires, Then the initial HTML reflects the source cover and caches a missing image briefly', async () => {
  const image = 'https://images.example/keynote.jpg'
  const discover = vi
    .spyOn(discovery, 'discoverExternalCover')
    .mockResolvedValue(image)
  const load = async () => {
    const response = await server.fetch(new Request(url), env)
    expect(response.status).toBe(200)
    return (await response.text()).split('</head>')[0]
  }
  try {
    const start = Date.now()
    expect(await load()).toContain(
      `<meta property="og:image" content="${image}"`,
    )
    expect(await load()).toContain(image)
    expect(discover).toHaveBeenCalledTimes(1)
    const expiry = () =>
      env.DB.prepare(
        "SELECT cover_expires_at FROM external_slides WHERE deck_id = 'external-cover'",
      ).first<number>('cover_expires_at')
    expect(await expiry()).toBeGreaterThanOrEqual(start + 86400_000)
    await env.DB.prepare(
      "UPDATE external_slides SET cover_expires_at = 0 WHERE deck_id = 'external-cover'",
    ).run()
    discover.mockResolvedValue(null)
    expect(await load()).not.toContain('og:image')
    expect(await load()).not.toContain('og:image')
    expect(discover).toHaveBeenCalledTimes(2)
    expect(await expiry()).toBeLessThanOrEqual(Date.now() + 600_000)
    await env.DB.prepare(
      "UPDATE external_slides SET published_at = NULL, cover_expires_at = 0 WHERE deck_id = 'external-cover'",
    ).run()
    expect((await server.fetch(new Request(url), env)).status).toBe(404)
    expect(discover).toHaveBeenCalledTimes(2)
  } finally {
    discover.mockRestore()
  }
})
