// The model is a stand-in. These tests exercise HTTP and local D1.
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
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
import { modelLines, modelStream, readModelInput } from './test-model'
import { MIN_CHARS_PER_PAGE } from './limits'
import { encodeEvent } from './stream-events'

type ModelInput = { messages: ChatMessage[]; stream: boolean }
const run = vi.fn(async (_model: string, input: ModelInput) => {
  if (!input.stream) throw new Error('Expected a streaming call')
  const { pages } = readModelInput(input.messages)
  return modelStream(modelLines(pages, 'ja', () => 'Translated'))
})
const production = await resolvedWorker('production')
const platform = await getPlatformProxy<Env>({
  persist: false,
  assetsDirectory: ASSETS_DIRECTORY.production,
  worker: {
    ...production,
    env: {
      ...production.env,
      TRANSLATION_STREAM: { type: 'text', value: 'on' },
    },
  },
})

const limits = {
  uncheckedSentencesAccepted: true,
  monthlyBudgetUnits: 1000,
  authorMonthlyBudgetUnits: 1000,
  unitsPerMillionChars: 450,
  authorWindowSeconds: 3600,
  authorPagesPerWindow: 100,
  maxSentences: 5,
  maxSentenceChars: 400,
  maxTotalChars: 2000,
}
const env = {
  ...testEnv(platform.env),
  AI: new Proxy(platform.env.AI, {
    get(target, key) {
      return key === 'run' ? run : Reflect.get(target, key)
    },
  }),
  TRANSLATION_LIMITS: limits,
} satisfies Env

beforeAll(async () => {
  await applyMigrations(env.DB)
  await signIn(env, 'alice')
  await seedPublic(env.DB, 'talk', 1, 'Talk')
})
beforeEach(async () => {
  await env.DB.prepare('DELETE FROM page_translations').run()
  await env.DB.prepare('DELETE FROM translation_usage').run()
  await setTranslationAllowed(env.DB, OWNER_ID, true, 2)
  run.mockReset()
})
afterAll(() => platform.dispose())

const pages = [5, 2, 3, 4, 1].map((page) => ({
  page,
  texts: ['文'.repeat(399) + page],
}))

function post(batch = pages, bindings: Env = env) {
  const url = new URL('/api/public/translations/alice/talk/stream', TEST_ORIGIN)
  return server.fetch(
    new Request(url, {
      method: 'POST',
      headers: { Origin: TEST_ORIGIN, 'Content-Type': 'application/json' },
      body: JSON.stringify({ target: 'en', pages: batch }),
    }),
    bindings,
  )
}

function translated({ page }: { page: number }) {
  return encodeEvent({
    event: 'page',
    page,
    status: 'translated',
    source: 'ja',
    texts: ['Translated'],
  })
}

function failed({ page }: { page: number }) {
  return encodeEvent({ event: 'page', page, status: 'failed' })
}

const done = encodeEvent({ event: 'done' })
const success = pages.map(translated).join('') + done
const failure = pages.map(failed).join('') + done

async function read(batch = pages, bindings: Env = env) {
  const response = await post(batch, bindings)
  expect(response.status).toBe(200)
  return response.text()
}

async function expectUsage(
  calls: number,
  rows: number,
  chars: number,
  saved: number,
) {
  expect(run).toHaveBeenCalledTimes(calls)
  const usage = await env.DB.prepare(
    'SELECT COUNT(*) AS n, COALESCE(SUM(chars), 0) AS chars FROM translation_usage',
  ).first()
  expect(usage).toEqual({ n: rows, chars })
  expect(
    await env.DB.prepare('SELECT COUNT(*) AS n FROM page_translations').first(),
  ).toEqual({ n: saved })
}

function requested() {
  const input = run.mock.calls[0][1]
  expect(input.stream).toBe(true)
  return readModelInput(input.messages).pages
}

async function seed(batch: typeof pages) {
  expect(await read(batch)).toBe(batch.map(translated).join('') + done)
  await expectUsage(1, batch.length, batch.length * 400, batch.length)
  run.mockClear()
}

test('Given five distinct 400-character pages, When translated together, Then one call reserves 2000 characters in five rows and saves five translations', async () => {
  expect(await read()).toBe(success)
  await expectUsage(1, 5, 2000, 5)
})

test('F50-AC203 F50-AC11: Given five saved pages, When requested again, Then all five arrive without another call or reservation', async () => {
  await seed(pages)
  expect(await read()).toBe(success)
  await expectUsage(0, 5, 2000, 5)
})

test('F50-AC203: Given two stored pages, When the first model line is held back, Then both arrive before the three newly reserved pages', async () => {
  const saved = [pages[1], pages[3]]
  const missing = [pages[0], pages[2], pages[4]]
  await seed(saved)
  const gate = Promise.withResolvers<string>()
  run.mockImplementationOnce(async () => modelStream(gate.promise))
  const response = await post()
  expect(response.status).toBe(200)
  if (!response.body) throw new Error('Missing event stream')
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  const prefix = saved.map(translated).join('')
  let text = ''
  try {
    while (text.length < prefix.length) {
      const chunk = await reader.read()
      if (chunk.done) break
      text += decoder.decode(chunk.value, { stream: true })
    }
    expect(text).toBe(prefix)
  } finally {
    gate.resolve(modelLines(missing, 'ja', () => 'Translated'))
  }
  while (true) {
    const chunk = await reader.read()
    text += decoder.decode(chunk.value, { stream: !chunk.done })
    if (chunk.done) break
  }
  expect(text).toBe(prefix + missing.map(translated).join('') + done)
  await expectUsage(1, 5, 2000, 5)
  expect(requested()).toEqual(missing)
})

test('F50-AC229 F50-AC16: Given one page left in the author hour, When five pages arrive, Then only the first in request order is reserved and translated', async () => {
  const bindings = {
    ...env,
    TRANSLATION_LIMITS: { ...limits, authorPagesPerWindow: 1 },
  }
  expect(await read(pages, bindings)).toBe(
    pages.slice(1).map(failed).join('') + translated(pages[0]) + done,
  )
  await expectUsage(1, 1, 400, 1)
  expect(requested()).toEqual([pages[0]])
})

const exhausted = {
  ...env,
  TRANSLATION_LIMITS: { ...limits, monthlyBudgetUnits: 0 },
}

test('F50-AC14: Given no monthly budget, When five new pages arrive, Then all fail without reservations or calls', async () => {
  expect(await read(pages, exhausted)).toBe(failure)
  await expectUsage(0, 0, 0, 0)
})

test('F50-AC14 F50-AC15: Given no monthly budget, When one page is stored, Then only that translation arrives', async () => {
  await seed([pages[0]])
  expect(await read(pages, exhausted)).toBe(
    translated(pages[0]) + pages.slice(1).map(failed).join('') + done,
  )
  await expectUsage(0, 1, 400, 1)
})

test('F50-AC11: Given identical texts on pages 2 and 7, When requested together, Then two events share one reservation and one saved translation', async () => {
  const twins = [pages[1], { ...pages[1], page: 7 }]
  expect(await read(twins)).toBe(twins.map(translated).join('') + done)
  await expectUsage(1, 1, 400, 1)
  expect(requested()).toEqual([twins[0]])
})

test('F50-AC197: Given a broken third line, When the stream ends, Then four translations survive and all five reservations remain', async () => {
  const lines = modelLines(pages, 'ja', () => 'Translated').split('\n')
  lines[2] = '{'
  run.mockImplementationOnce(async () => modelStream(lines.join('\n')))
  const valid = pages.filter(({ page }) => page !== 3)
  expect(await read()).toBe(
    valid.map(translated).join('') + failed(pages[2]) + done,
  )
  await expectUsage(1, 5, 2000, 4)
})

test('F50-AC18: Given a model exception, When the batch fails, Then five failures and done reveal no details and all reservations remain', async () => {
  run.mockRejectedValueOnce(new Error('Private model error'))
  const body = await read()
  expect(body).not.toContain('Private model error')
  expect(body).toBe(failure)
  await expectUsage(1, 5, 2000, 0)
})

test('Given ten characters, When translated, Then the ledger charges the minimum per page', async () => {
  const short = { page: 1, texts: ['文'.repeat(10)] }
  expect(await read([short])).toBe(translated(short) + done)
  await expectUsage(1, 1, MIN_CHARS_PER_PAGE, 1)
})

test('F50-AC214 F50-AC29: Given a saved translation, When the author opts out, Then access is denied without another reservation or call', async () => {
  await seed([pages[0]])
  await setTranslationAllowed(env.DB, OWNER_ID, false, 3)
  const response = await post()
  expect(response.status).toBe(403)
  expect(await response.json()).toStrictEqual({
    error: 'Translation is not available for this slide',
  })
  await expectUsage(0, 1, 400, 1)
})

test('F50-AC27: Given an invalid gateway name, When five pages arrive, Then all fail without a direct model call', async () => {
  const bindings = { ...env, TRANSLATION_AI_GATEWAY: 'invalid name' }
  expect(await read(pages, bindings)).toBe(failure)
  await expectUsage(0, 5, 2000, 0)
})

test('Given no AI binding, When five pages arrive, Then five failures and done arrive over HTTP 200', async () => {
  const bindings = { ...env }
  Reflect.deleteProperty(bindings, 'AI')
  expect(await read(pages, bindings)).toBe(failure)
  await expectUsage(0, 5, 2000, 0)
})
