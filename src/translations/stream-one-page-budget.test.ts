// The model is a stand-in. HTTP and D1 use local bindings.
import { afterAll, expect, test, vi } from 'vitest'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
import {
  OWNER_ID,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'
import { ASSETS_DIRECTORY, resolvedWorker } from '../test-worker-config'
import { setTranslationAllowed } from './author-setting-store'
import type { ChatMessage } from './prompt'
import { encodeEvent } from './stream-events'
import { modelLines, modelStream, readModelInput } from './test-model'

const worker = await resolvedWorker('production')
const platform = await getPlatformProxy<Env>({
  persist: false,
  assetsDirectory: ASSETS_DIRECTORY.production,
  worker: {
    ...worker,
    env: { ...worker.env, TRANSLATION_STREAM: { type: 'text', value: 'on' } },
  },
})
afterAll(() => platform.dispose())

test('F50-AC229: Given one page of monthly budget and no saved translations, When pages arrive in priority order, Then only the first page is reserved and translated', async () => {
  type Input = { messages: ChatMessage[] }
  const run = vi.fn(async (_model: string, input: Input) => {
    const { pages } = readModelInput(input.messages)
    return modelStream(modelLines(pages, 'ja', () => 'Sky'))
  })
  const env: Env = {
    ...testEnv(platform.env),
    AI: new Proxy(platform.env.AI, {
      get: (target, key) => (key === 'run' ? run : Reflect.get(target, key)),
    }),
    TRANSLATION_LIMITS: {
      uncheckedSentencesAccepted: true,
      monthlyBudgetUnits: 1,
      authorMonthlyBudgetUnits: 1000,
      unitsPerMillionChars: 10000,
      authorWindowSeconds: 3600,
      authorPagesPerWindow: 100,
      maxSentences: 5,
      maxSentenceChars: 100,
      maxTotalChars: 500,
    },
  }
  const db = env.DB
  await applyMigrations(db)
  await signIn(env, 'alice')
  await seedPublic(db, 'talk', 1, 'Talk')
  await setTranslationAllowed(db, OWNER_ID, true, 2)
  const pages = [5, 2, 3].map((page) => ({
    page,
    texts: ['空'.repeat(99) + page],
  }))
  const url = new URL('/api/public/translations/alice/talk/stream', TEST_ORIGIN)
  const request = new Request(url, {
    method: 'POST',
    headers: { Origin: TEST_ORIGIN, 'Content-Type': 'application/json' },
    body: JSON.stringify({ target: 'en', pages }),
  })
  const response = await server.fetch(request, env)
  expect(response.status).toBe(200)
  const first = encodeEvent({
    event: 'page',
    page: 5,
    status: 'translated',
    source: 'ja',
    texts: ['Sky'],
  })
  const failed = (page: number) =>
    encodeEvent({ event: 'page', page, status: 'failed' })
  expect(await response.text()).toBe(
    failed(2) + failed(3) + first + encodeEvent({ event: 'done' }),
  )
  expect(run).toHaveBeenCalledOnce()
  const requested = readModelInput(run.mock.calls[0][1].messages)
  expect(requested.pages).toEqual([pages[0]])
  const usage = db.prepare('SELECT chars FROM translation_usage')
  const saved = db.prepare('SELECT texts FROM page_translations')
  expect(await usage.raw()).toEqual([[100]])
  expect(await saved.raw()).toEqual([['["Sky"]']])
})
