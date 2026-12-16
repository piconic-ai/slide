import { Hono } from 'hono'
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest'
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
import { encodeEvent } from './stream-events'
import { eventStream } from './stream-response'
import { STREAM_DEADLINE_MS, streamOutcomes } from './stream-routes'
import { eventOf, type PageOutcome } from './translate-pages'

const first: PageOutcome = { page: 1, kind: 'skipped' }
const page = encodeEvent(eventOf(first))
const error = encodeEvent({ event: 'error' })
const done = encodeEvent({ event: 'done' })

function open(
  outcomes: AsyncIterable<PageOutcome>,
  deadline?: number,
  signal?: AbortSignal,
) {
  const app = new Hono<{ Bindings: Env }>()
  app.get('/', (c) => streamOutcomes(outcomes, c, deadline))
  return app.request('/', { signal })
}

function readerOf(response: Response) {
  expect(response.status).toBe(200)
  if (!response.body) throw new Error('Missing response body')
  return response.body.getReader()
}

afterEach(() => {
  vi.useRealTimers()
})

test('F50-AC234: Given a page before the deadline, When the stream completes, Then page and done arrive and the timer is cleared', async () => {
  vi.useFakeTimers()
  const gate = Promise.withResolvers<void>()
  async function* source() {
    await gate.promise
    yield first
  }
  const response = await open(source())
  expect(vi.getTimerCount()).toBe(1)
  gate.resolve()
  expect(await response.text()).toBe(page + done)
  expect(vi.getTimerCount()).toBe(0)
})

test('F50-AC234: Given two pages, When the deadline follows the first page, Then error closes the stream without starting the second', async () => {
  vi.useFakeTimers()
  const gate = Promise.withResolvers<void>()
  const translate = vi.fn((page: number): PageOutcome => ({
    page,
    kind: 'skipped',
  }))
  async function* source() {
    await gate.promise
    yield translate(1)
    yield translate(2)
  }
  const reader = readerOf(await open(source(), Date.now() + 1))
  const pending = reader.read()
  gate.resolve()
  const result = await pending
  vi.advanceTimersByTime(1)
  expect(new TextDecoder().decode(result.value)).toBe(page)
  expect(new TextDecoder().decode((await reader.read()).value)).toBe(error)
  expect((await reader.read()).done).toBe(true)
  expect(translate).toHaveBeenCalledTimes(1)
})

function pendingPage() {
  const started = Promise.withResolvers<void>()
  const gate = Promise.withResolvers<void>()
  async function* source() {
    started.resolve()
    await gate.promise
    yield first
  }
  return { started: started.promise, gate, outcomes: source() }
}

test('F50-AC234: Given an unfinished page, When the deadline passes, Then error closes the stream before the page finishes', async () => {
  vi.useFakeTimers()
  const { started, gate, outcomes } = pendingPage()
  const response = await open(outcomes, Date.now() + 1)
  await started
  vi.advanceTimersByTime(1)
  expect(await response.text()).toBe(error)
  gate.resolve()
})

test('F50-AC234: Given time spent before streaming, When the connection reaches thirty seconds, Then only the remaining time was available', async () => {
  vi.useFakeTimers()
  const deadline = Date.now() + STREAM_DEADLINE_MS
  vi.advanceTimersByTime(29_999)
  const { started, gate, outcomes } = pendingPage()
  const response = await open(outcomes, deadline)
  await started
  expect(vi.getTimerCount()).toBe(1)
  vi.advanceTimersByTime(1)
  expect(await response.text()).toBe(error)
  expect(vi.getTimerCount()).toBe(0)
  gate.resolve()
})

test.each([0, -1])(
  'F50-AC234: Given %i ms remaining, When streaming starts, Then error arrives without starting any page',
  async (remainingMs) => {
    vi.useFakeTimers()
    const translate = vi.fn(() => first)
    async function* source() {
      yield translate()
    }
    const response = await open(source(), Date.now() + remainingMs)
    expect(await response.text()).toBe(error)
    expect(translate).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  },
)

test('F50-AC234: Given a closed stream, When the pending page throws late, Then its rejection is handled without another event', async () => {
  vi.useFakeTimers()
  const { started, gate, outcomes } = pendingPage()
  const reader = readerOf(await open(outcomes, Date.now() + 1))
  await started
  vi.advanceTimersByTime(1)
  expect(new TextDecoder().decode((await reader.read()).value)).toBe(error)
  await reader.closed
  // Vitest reports an unhandled rejection if the outstanding read is abandoned.
  gate.reject(new Error('Late failure'))
  expect((await reader.read()).done).toBe(true)
})

test('F50-AC204: Given a pending page, When the request aborts, Then the stream closes silently and clears its timer', async () => {
  vi.useFakeTimers()
  const request = new AbortController()
  const { started, gate, outcomes } = pendingPage()
  const response = await open(outcomes, undefined, request.signal)
  await started
  request.abort()
  expect(await response.text()).toBe('')
  expect(vi.getTimerCount()).toBe(0)
  gate.resolve()
})

test('F50-AC204: Given a pending page, When the reader cancels, Then the timer and abort listener are removed', async () => {
  vi.useFakeTimers()
  const { signal } = new AbortController()
  const add = vi.spyOn(signal, 'addEventListener')
  const remove = vi.spyOn(signal, 'removeEventListener')
  const { started, gate, outcomes } = pendingPage()
  const reader = eventStream(outcomes, { signal, remainingMs: 1 }).getReader()
  await started
  expect(vi.getTimerCount()).toBe(1)
  expect(add).toHaveBeenCalledWith('abort', expect.any(Function))
  await reader.cancel()
  expect(vi.getTimerCount()).toBe(0)
  expect(remove).toHaveBeenCalledWith('abort', add.mock.calls[0][1])
  gate.resolve()
  expect((await reader.read()).done).toBe(true)
})

test('F50-AC234: Given a closed stream, When the pending page resolves late, Then no page follows the error', async () => {
  vi.useFakeTimers()
  const started = Promise.withResolvers<void>()
  const pageResult = Promise.withResolvers<IteratorResult<PageOutcome>>()
  const outcomes = {
    [Symbol.asyncIterator]() {
      return {
        next() {
          started.resolve()
          return pageResult.promise
        },
      }
    },
  }
  const reader = readerOf(await open(outcomes, Date.now() + 1))
  await started.promise
  vi.advanceTimersByTime(1)
  expect(new TextDecoder().decode((await reader.read()).value)).toBe(error)
  await reader.closed
  pageResult.resolve({ done: false, value: first })
  await pageResult.promise
  expect((await reader.read()).done).toBe(true)
})

test('F50-AC204: Given an already aborted request, When streaming starts, Then it closes silently without translating', async () => {
  vi.useFakeTimers()
  const translate = vi.fn(() => first)
  async function* source() {
    yield translate()
  }
  const response = await open(source(), undefined, AbortSignal.abort())
  expect(await response.text()).toBe('')
  expect(translate).not.toHaveBeenCalled()
  expect(vi.getTimerCount()).toBe(0)
})

test('F50-AC234: Given an empty source, When streaming completes, Then only done arrives', async () => {
  vi.useFakeTimers()
  async function* source() {
    yield* []
  }
  const response = await open(source())
  expect(await response.text()).toBe(done)
  expect(vi.getTimerCount()).toBe(0)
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
const env = testEnv(platform.env)
beforeAll(async () => {
  await applyMigrations(env.DB)
  await signIn(env, 'alice')
  await seedPublic(env.DB, 'talk', 1, 'Talk')
  await setTranslationAllowed(env.DB, OWNER_ID, true, 2)
})
afterAll(() => platform.dispose())

test('F50-AC204: Given two pages, When the reader cancels after the first, Then its translation and reservation remain and the second never starts', async () => {
  const gate = Promise.withResolvers<void>()
  const run = vi.fn(async () => {
    await gate.promise
    const content = JSON.stringify({ source: 'ja', texts: ['First'] })
    return { choices: [{ message: { content } }] }
  })
  const bindings = {
    ...env,
    AI: new Proxy(env.AI, {
      get(target, key) {
        return key === 'run' ? run : Reflect.get(target, key)
      },
    }),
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
  } satisfies Env
  const url = new URL('/api/public/translations/alice/talk/stream', TEST_ORIGIN)
  const pages = [
    { page: 1, texts: ['最初'] },
    { page: 2, texts: ['次'] },
  ]
  const response = await server.fetch(
    new Request(url, {
      method: 'POST',
      headers: { Origin: TEST_ORIGIN, 'Content-Type': 'application/json' },
      body: JSON.stringify({ target: 'en', pages }),
    }),
    bindings,
  )
  const reader = readerOf(response)
  const pending = reader.read()
  gate.resolve()
  const result = await pending
  await reader.cancel()
  expect(new TextDecoder().decode(result.value)).toBe(
    encodeEvent({
      event: 'page',
      page: 1,
      status: 'translated',
      source: 'ja',
      texts: ['First'],
    }),
  )
  expect((await reader.read()).done).toBe(true)
  for (const table of ['page_translations', 'translation_usage']) {
    const row = await env.DB.prepare(
      `SELECT COUNT(*) AS n FROM ${table}`,
    ).first()
    expect(row).toEqual({ n: 1 })
  }
  expect(run).toHaveBeenCalledTimes(1)
})
