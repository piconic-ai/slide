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
import { eventStream, withDeadline } from './stream-response'
import { STREAM_DEADLINE_MS, streamOutcomes } from './stream-shared-routes'
import { modelStream } from './test-model'
import * as batch from './translate-batch'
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

test.each(['cancel', 'abort', 'deadline'])(
  'F50-AC204: Given an iterator suspended at yield, When %s ends the stream, Then its finally block runs',
  async (reason) => {
    vi.useFakeTimers()
    const request = new AbortController()
    const finalized = vi.fn()
    const produce = vi.fn(() => first)
    async function* source() {
      try {
        yield produce()
        yield produce()
      } finally {
        finalized()
      }
    }
    const reader = eventStream(source(), {
      signal: request.signal,
      remainingMs: 1,
    }).getReader()
    // Leave the first event queued so backpressure holds the iterator at yield.
    await vi.advanceTimersByTimeAsync(0)
    expect(produce).toHaveBeenCalledOnce()
    expect(finalized).not.toHaveBeenCalled()
    if (reason === 'cancel') await reader.cancel()
    else if (reason === 'abort') request.abort()
    else vi.advanceTimersByTime(1)
    await vi.advanceTimersByTimeAsync(0)
    expect(finalized).toHaveBeenCalledOnce()
  },
)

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

function streamBindings(run: () => Promise<unknown>) {
  return {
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
}

test('F50-AC234: Given pending work, When it finishes in time, Then the value arrives and the timer is cleared', async () => {
  vi.useFakeTimers()
  const gate = Promise.withResolvers<number>()
  const result = withDeadline(gate.promise, 10)
  // Keep unrelated event-loop callbacks out of the fake timer count.
  vi.advanceTimersByTime(9)
  expect(vi.getTimerCount()).toBe(1)
  gate.resolve(42)
  expect(await result).toEqual({ kind: 'done', value: 42 })
  expect(vi.getTimerCount()).toBe(0)
})

test('F50-AC234: Given time remaining, When work rejects first, Then the rejection propagates and the timer is cleared', async () => {
  vi.useFakeTimers()
  const failure = new Error('Failed')
  await expect(withDeadline(Promise.reject(failure), 10)).rejects.toBe(failure)
  expect(vi.getTimerCount()).toBe(0)
})

test.each([10, 0, -1])(
  'F50-AC234: Given %i ms remaining, When time runs out, Then late is returned and a later rejection is handled',
  async (remainingMs) => {
    vi.useFakeTimers()
    const gate = Promise.withResolvers<void>()
    const result = withDeadline(gate.promise, remainingMs)
    if (remainingMs > 0) vi.advanceTimersByTime(remainingMs)
    expect(await result).toEqual({ kind: 'late' })
    expect(vi.getTimerCount()).toBe(0)
    gate.reject(new Error('Late failure'))
    await vi.advanceTimersByTimeAsync(0)
  },
)

test.each(['body', 'permission check'])(
  'F50-AC234: Given a stalled %s, When the connection reaches thirty seconds, Then HTTP returns 503 without reserving or calling AI',
  async (stage) => {
    vi.useFakeTimers()
    const run = vi.fn(async () => ({}))
    const raw = vi.fn(() => Promise.withResolvers<never>().promise)
    const prepare = vi.fn(() => ({ bind: () => ({ raw }) }))
    const DB: D1Database = new Proxy(env.DB, {
      get(target, key) {
        // A read session (F51) must go through this stand-in too.
        if (key === 'withSession') return () => DB
        return key === 'prepare' ? prepare : Reflect.get(target, key)
      },
    })
    const url = new URL(
      '/api/public/translations/alice/talk/stream',
      TEST_ORIGIN,
    )
    let input!: ReadableStreamDefaultController<Uint8Array>
    const request = new Request(url, {
      ...{ duplex: 'half' },
      method: 'POST',
      headers: { Origin: TEST_ORIGIN, 'Content-Type': 'application/json' },
      body: new ReadableStream<Uint8Array>({
        start(controller) {
          input = controller
        },
      }),
    })
    const received = vi.fn((result: Response) => result)
    const response = Promise.resolve(
      server.fetch(request, { ...streamBindings(run), DB }),
    ).then(received)
    await vi.advanceTimersByTimeAsync(10_000)
    const pages = [{ page: 1, texts: ['最初'] }]
    const body = JSON.stringify({ target: 'en', pages })
    input.enqueue(new TextEncoder().encode(body))
    if (stage === 'permission check') input.close()
    await vi.advanceTimersByTimeAsync(19_999)
    expect(raw).toHaveBeenCalledTimes(stage === 'body' ? 0 : 1)
    expect(received).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(received).toHaveBeenCalledOnce()
    const result = await response
    expect(result.status).toBe(503)
    expect(await result.json()).toEqual({
      error: 'Translation is not available right now',
    })
    if (stage === 'body') input.close()
    await vi.advanceTimersByTimeAsync(0)
    expect(prepare).toHaveBeenCalledTimes(stage === 'body' ? 0 : 1)
    expect(run).not.toHaveBeenCalled()
  },
)

test('F50-AC204: Given two reserved pages, When the reader cancels before the second line ends, Then both reservations and only the first translation remain', async ({
  onTestFinished,
}) => {
  const finished = Promise.withResolvers<void>()
  const { translateBatch } = batch
  // Upstream cancellation can precede a save of the buffered last line.
  const spy = vi
    .spyOn(batch, 'translateBatch')
    .mockImplementationOnce(async function* (ports, input) {
      try {
        yield* translateBatch(ports, input)
      } finally {
        finished.resolve()
      }
    })
  onTestFinished(() => spy.mockRestore())

  const reading = Promise.withResolvers<void>()
  const gate = Promise.withResolvers<void>()
  const run = vi.fn(async () => {
    const one = JSON.stringify({ page: 1, source: 'ja', texts: ['First'] })
    const two = JSON.stringify({ page: 2, source: 'ja', texts: ['Next'] })
    // Buffer a valid tail so stopping the input still yields a parsed answer.
    const source = modelStream(one + '\n' + two, '\n').getReader()
    return new ReadableStream<Uint8Array>(
      {
        async start(controller) {
          controller.enqueue((await source.read()).value!)
        },
        async pull(controller) {
          reading.resolve()
          await gate.promise
          controller.enqueue((await source.read()).value!)
          controller.close()
          await source.cancel()
        },
      },
      // Only signal a pending read when the consumer asks for the terminator.
      { highWaterMark: 0 },
    )
  })
  const bindings = streamBindings(run)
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
  const result = await reader.read()
  await reading.promise
  await reader.cancel()
  gate.resolve()
  await finished.promise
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
  expect(run).toHaveBeenCalledTimes(1)
  expect(
    await env.DB.prepare('SELECT COUNT(*) AS n FROM translation_usage').first(),
  ).toEqual({ n: 2 })
  expect(
    await env.DB.prepare('SELECT COUNT(*) AS n FROM page_translations').first(),
  ).toEqual({ n: 1 })
})
