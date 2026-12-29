import { expect, test } from 'vitest'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
import {
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'
import { ASSETS_DIRECTORY, resolvedWorker } from '../test-worker-config'

test('F50-AC191 F50-AC279: Given a streaming viewer, When rendered, Then the deck has no hold or fade and the idle mark starts the screen controls in navigation', async () => {
  const worker = await resolvedWorker('production')
  const platform = await getPlatformProxy<Env>({
    persist: false,
    assetsDirectory: ASSETS_DIRECTORY.production,
    worker: {
      ...worker,
      env: { ...worker.env, TRANSLATION_STREAM: { type: 'text', value: 'on' } },
    },
  })
  try {
    const env: Env = {
      ...testEnv(platform.env),
      TRANSLATION_LIMITS: {
        uncheckedSentencesAccepted: true,
        monthlyBudgetUnits: 1000,
        authorMonthlyBudgetUnits: 1000,
        unitsPerMillionChars: 100,
        authorWindowSeconds: 3600,
        authorPagesPerWindow: 100,
        maxSentences: 5,
        maxSentenceChars: 20,
        maxTotalChars: 40,
      },
    }
    await applyMigrations(env.DB)
    await signIn(env)
    await seedPublic(env.DB, 'talk', 1, '日本語の発表')
    const response = await server.fetch(
      new Request(TEST_ORIGIN + '/@owner/talk?lang=en'),
      env,
    )
    expect(response.status).toBe(200)
    const html = await response.text()
    const deck = html.match(/<iframe[^>]*id="deck"[^>]*>/)?.[0]
    expect(deck).toContain('data-translation-turned')
    expect(deck).not.toContain('data-translation-hold')
    const mark = html.match(/<div[^>]*data-translation-mark[^>]*>/)?.[0]
    expect(mark).not.toMatch(/\bhidden\b/)
    expect(mark).toContain('data-idle=""')
    expect(html.replace(/<!--[\s\S]*?-->/g, '')).toMatch(
      /data-viewer-page-nav.*ViewerPageNav_viewer.*viewer-screens[^>]*>\s*<div\b[^>]*data-translation-mark.*<h1/s,
    )
  } finally {
    await platform.dispose()
  }
})
