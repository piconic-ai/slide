// The model is a stand-in. These tests exercise HTTP and local D1.
import { Hono } from 'hono'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
import {
  OWNER_ID,
  seedDeck,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'
import { ASSETS_DIRECTORY, resolvedWorker } from '../test-worker-config'
import { setTranslationAllowed } from './author-setting-store'
import type { ChatMessage } from './prompt'
import { maxBodyBytes } from './receive-caps'
import {
  EMPTY_EVENTS,
  nextEvents,
  parseStreamEvent,
  type StreamEvent,
} from './stream-events'
import { streamOutcomes } from './stream-routes'
import type { PageOutcome } from './translate-pages'

function answer(texts: string[]) {
  const content = JSON.stringify({ source: 'ja', texts })
  return { choices: [{ message: { content } }] }
}

async function translate(_model: string, input: { messages: ChatMessage[] }) {
  const user = input.messages.find((message) => message.role === 'user')
  if (!user) throw new Error('Missing user message')
  const { texts }: { texts: string[] } = JSON.parse(user.content)
  return answer(texts.map((text) => 'EN: ' + text))
}

const run = vi.fn(translate)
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
  unitsPerMillionChars: 100,
  authorWindowSeconds: 3600,
  authorPagesPerWindow: 100,
  maxSentences: 5,
  maxSentenceChars: 20,
  maxTotalChars: 40,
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

// Only the text binding varies. Keep the seeded D1 database for every flag.
async function withFlag(value: string): Promise<Env> {
  const flag = await getPlatformProxy<Pick<Env, 'TRANSLATION_STREAM'>>({
    persist: false,
    worker: { env: { TRANSLATION_STREAM: { type: 'text', value } } },
  })
  try {
    return { ...env, TRANSLATION_STREAM: flag.env.TRANSLATION_STREAM }
  } finally {
    await flag.dispose()
  }
}

beforeAll(async () => {
  await applyMigrations(env.DB)
  await signIn(env, 'alice')
  await seedPublic(env.DB, 'talk', 1, 'Talk')
  await seedDeck(env.DB, 'draft')
})
beforeEach(async () => {
  await env.DB.prepare('DELETE FROM page_translations').run()
  await env.DB.prepare('DELETE FROM translation_usage').run()
  await setTranslationAllowed(env.DB, OWNER_ID, true, 2)
  run.mockReset()
})
afterAll(() => platform.dispose())

const first = { page: 3, texts: ['最初'] }
const second = { page: 1, texts: ['次'] }
const bodyOf = (pages: unknown) => JSON.stringify({ target: 'en', pages })
const both = bodyOf([first, second])
const legacy = {
  path: 'alice/talk',
  body: JSON.stringify({ target: 'en', texts: first.texts }),
}
const translated = {
  event: 'page',
  page: 3,
  status: 'translated',
  source: 'ja',
  texts: ['EN: 最初'],
}
const next = { ...translated, page: 1, texts: ['EN: 次'] }
const done = { event: 'done' }

async function post({
  path = 'alice/talk/stream',
  body = both,
  origin = TEST_ORIGIN,
  contentType = 'application/json',
  bindings = env,
}: {
  path?: string
  body?: string
  origin?: string
  contentType?: string
  bindings?: Env
} = {}) {
  const url = new URL('/api/public/translations/' + path, TEST_ORIGIN)
  const response = await server.fetch(
    new Request(url, {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': contentType },
      body,
    }),
    bindings,
  )
  expect(response.headers.get('Cache-Control')).toBe('private, no-store')
  return response
}

async function* events(response: Response, chunks: string[] = []) {
  expect(response.status).toBe(200)
  expect(response.headers.get('Content-Type')).toMatch(
    /^text\/event-stream(;|$)/,
  )
  if (!response.body) throw new Error('Missing event stream')
  const reader = response.body.getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let state = EMPTY_EVENTS
  try {
    while (true) {
      const { done, value } = await reader.read()
      const text = decoder.decode(value, { stream: !done })
      chunks.push(text)
      const result = nextEvents(state, text)
      state = result.state
      for (const raw of result.events) {
        const event: StreamEvent | null = parseStreamEvent(raw)
        if (!event) throw new Error('Invalid event')
        yield event
      }
      if (done) break
    }
    expect(state).toStrictEqual(EMPTY_EVENTS)
  } finally {
    reader.releaseLock()
  }
}

async function refused(response: Response, status: number, error: string) {
  expect(response.status).toBe(status)
  expect(await response.json()).toStrictEqual({ error })
  expect(run).not.toHaveBeenCalled()
}

function throwingDatabase() {
  const prepare = vi.fn(() => {
    throw new Error('Private database error')
  })
  const DB = new Proxy(env.DB, {
    get(target, key) {
      return key === 'prepare' ? prepare : Reflect.get(target, key)
    },
  })
  return { DB, prepare }
}

test.each(['', 'bob/other'])(
  'Given flag %j, When requesting alice/talk, Then the route returns 404 without a lookup, reservation or translation',
  async (flag) => {
    const { DB, prepare } = throwingDatabase()
    const bindings = { ...(await withFlag(flag)), DB }
    await refused(await post({ bindings }), 404, 'Not found')
    expect(prepare).not.toHaveBeenCalled()
    for (const table of ['translation_usage', 'page_translations']) {
      expect(await env.DB.prepare(`SELECT * FROM ${table}`).first()).toBeNull()
    }
  },
)

test.each(['alice/talk', 'on'])(
  'Given flag %j, When requesting alice/talk, Then it streams both pages',
  async (flag) => {
    const bindings = flag === 'on' ? env : await withFlag(flag)
    const response = await post({ bindings })
    expect(await Array.fromAsync(events(response))).toStrictEqual([
      translated,
      next,
      done,
    ])
  },
)

test('Given an empty flag, When posting to the original route, Then it still returns the translation as JSON', async () => {
  const response = await post({ ...legacy, bindings: await withFlag('') })
  expect(response.status).toBe(200)
  expect(await response.json()).toStrictEqual({
    translated: true,
    texts: translated.texts,
  })
})

test.each([both, '{'])(
  'Given another origin and body %j, When posted, Then the origin is rejected before parsing',
  async (body) => {
    await refused(
      await post({ origin: 'https://another.example', body }),
      403,
      'Request translations from the service’s own pages',
    )
  },
)

test('Given a non-JSON content type, When posted, Then the response is 415', async () => {
  await refused(
    await post({ contentType: 'text/plain' }),
    415,
    'Send the request as application/json',
  )
})

test.each([
  '{',
  bodyOf([]),
  bodyOf([first, first]),
  bodyOf([{ page: '1', texts: ['文'] }]),
  bodyOf([{ page: 1, texts: [1] }]),
])(
  'F50-AC19: Given malformed input %j, When posted, Then the response is 400 without a model call',
  async (body) => {
    await refused(await post({ body }), 400, 'Invalid translation request')
  },
)

const bodyLimit = maxBodyBytes(limits) + 512
const pages = Array.from({ length: 6 }, (_, i) => ({
  page: i + 1,
  texts: ['Page ' + i],
}))

test.each([
  ['six pages', bodyOf(pages)],
  ['a long sentence', bodyOf([{ page: 1, texts: ['文'.repeat(21)] }])],
  ['an oversized body', bodyOf(pages.slice(0, 5)).padEnd(bodyLimit + 1)],
])(
  'F50-AC19: Given %s, When posted, Then the response is 413 without a model call',
  async (_, body) => {
    await refused(
      await post({ body }),
      413,
      'Translation request exceeds limits',
    )
  },
)

test('F50-AC19: Given five pages at the byte limit, When posted, Then the envelope fits', async () => {
  const body = bodyOf(pages.slice(0, 5)).padEnd(bodyLimit)
  const results = await Array.fromAsync(events(await post({ body })))
  expect(results).toStrictEqual([
    ...pages.slice(0, 5).map(({ page }) => ({
      event: 'page',
      page,
      status: 'skipped',
    })),
    done,
  ])
})

const unavailable = 'Translation is not available for this slide'

test('F50-AC214: Given disabled settings, an unpublished, missing or invalid deck, or an opt-out, When posted, Then the refusal is identical', async () => {
  const bindings = { ...env, TRANSLATION_LIMITS: undefined }
  await refused(await post({ bindings }), 403, unavailable)
  for (const path of ['alice/draft', 'alice/missing', 'alice/invalid!']) {
    await refused(await post({ path: path + '/stream' }), 403, unavailable)
  }
  await setTranslationAllowed(env.DB, OWNER_ID, false, 1)
  await refused(await post(), 403, unavailable)
})

test('F50-AC214 F50-AC29: Given a stored translation, When the author opts out, Then the stream refuses even the saved page', async () => {
  const response = await post(legacy)
  expect(await response.json()).toStrictEqual({
    translated: true,
    texts: translated.texts,
  })
  expect(
    await env.DB.prepare('SELECT * FROM page_translations').first(),
  ).not.toBeNull()
  run.mockClear()
  await setTranslationAllowed(env.DB, OWNER_ID, false, 1)
  await refused(await post({ body: bodyOf([first]) }), 403, unavailable)
})

test('F50-AC197: Given two Japanese pages, When streaming is on, Then two translated pages and done arrive in an uncached event stream', async () => {
  expect(await Array.fromAsync(events(await post()))).toStrictEqual([
    translated,
    next,
    done,
  ])
  expect(run).toHaveBeenCalledTimes(2)
})

test('F50-AC195: Given two gated answers, When only the first is released, Then its page is readable before the second finishes', async () => {
  const a = Promise.withResolvers<ReturnType<typeof answer>>()
  const b = Promise.withResolvers<ReturnType<typeof answer>>()
  const started = Promise.withResolvers<void>()
  const waiting = Promise.withResolvers<void>()
  run
    .mockImplementationOnce(() => {
      started.resolve()
      return a.promise
    })
    .mockImplementationOnce(() => {
      waiting.resolve()
      return b.promise
    })
  const reader = events(await post())
  const firstResult = reader.next()
  await started.promise
  a.resolve(answer(translated.texts))
  try {
    expect((await firstResult).value).toStrictEqual(translated)
    await waiting.promise
  } finally {
    b.resolve(answer(next.texts))
  }
  expect(await Array.fromAsync(reader)).toStrictEqual([next, done])
})

test('F50-AC197 F50-AC18: Given a second model call that throws, When streamed, Then the first translation survives and the failure stays private', async () => {
  run
    .mockImplementationOnce(translate)
    .mockRejectedValueOnce(new Error('Private model error'))
  const chunks: string[] = []
  expect(await Array.fromAsync(events(await post(), chunks))).toStrictEqual([
    translated,
    { event: 'page', page: 1, status: 'failed' },
    done,
  ])
  expect(chunks.join('')).not.toContain('Private model error')
})

test('F50-AC197 F50-AC16: Given no budget, When one page is already English and one needs translation, Then they are skipped and failed respectively without a model call', async () => {
  const bindings = {
    ...env,
    TRANSLATION_LIMITS: { ...limits, authorPagesPerWindow: 0 },
  }
  const body = bodyOf([{ page: 3, texts: ['First'] }, second])
  const response = await post({ bindings, body })
  expect(await Array.fromAsync(events(response))).toStrictEqual([
    { event: 'page', page: 3, status: 'skipped' },
    { event: 'page', page: 1, status: 'failed' },
    done,
  ])
  expect(run).not.toHaveBeenCalled()
})

test('F50-AC203 F50-AC11: Given two saved pages, When requested again, Then both translations arrive without more model calls', async () => {
  for (let i = 0; i < 2; i++) {
    expect(await Array.fromAsync(events(await post()))).toStrictEqual([
      translated,
      next,
      done,
    ])
    expect(run).toHaveBeenCalledTimes(2)
  }
})

test('F50-AC18: Given a failed deck lookup, When posted, Then the response is a generic 503 and only a fixed message is logged', async () => {
  const { DB, prepare } = throwingDatabase()
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    await refused(
      await post({ bindings: { ...env, DB } }),
      503,
      'Translation is not available right now',
    )
    expect(prepare).toHaveBeenCalled()
    expect(log).toHaveBeenCalledExactlyOnceWith('Translation failed')
  } finally {
    log.mockRestore()
  }
})

test('F50-AC18: Given a source that throws after one page, When streamed, Then an empty error ends the response without done', async () => {
  async function* broken(): AsyncIterable<PageOutcome> {
    yield { page: 3, kind: 'skipped' }
    throw new Error('Private source error')
  }
  const app = new Hono<{ Bindings: Env }>()
  app.get('/', (c) => streamOutcomes(broken(), c))
  const response = await app.request('/', {}, env)
  expect(await response.text()).toBe(
    'event: page\ndata: {"page":3,"status":"skipped"}\n\nevent: error\ndata: {}\n\n',
  )
})
