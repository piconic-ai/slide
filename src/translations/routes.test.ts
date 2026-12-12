// The model is a stand-in; this suite does not show that Workers AI works.
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { getPlatformProxy } from 'wrangler'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
import {
  seedDeck,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import type { ChatMessage } from './prompt'

const run = vi.fn(
  async (_model: string, input: { messages: ChatMessage[] }) => {
    const user = input.messages.find((message) => message.role === 'user')
    if (!user) throw new Error('Missing user message')
    const { texts }: { texts: string[] } = JSON.parse(user.content)
    const content = JSON.stringify({
      source: 'ja',
      texts: texts.map((text) => 'EN: ' + text),
    })
    return { choices: [{ message: { content } }] }
  },
)

const platform = await getPlatformProxy<Env>({ persist: false })
const env: Env = {
  ...testEnv(platform.env),
  AI: { run } as unknown as Env['AI'],
  TRANSLATION_LIMITS: {
    monthlyBudgetYen: 1000,
    yenPerMillionChars: 100,
    authorWindowSeconds: 3600,
    authorPagesPerWindow: 100,
    maxSentences: 3,
    maxSentenceChars: 20,
    maxTotalChars: 40,
  },
}

beforeAll(async () => {
  await applyMigrations(env.DB)
  await signIn(env, 'alice')
  await seedPublic(env.DB, 'talk', 1, 'Talk')
  await seedDeck(env.DB, 'draft')
})
beforeEach(() => {
  run.mockClear()
})
afterAll(() => platform.dispose())

const page = (texts: string[]) => JSON.stringify({ target: 'en', texts })

async function post({
  path = 'alice/talk',
  body = page(['こんにちは']),
  origin = TEST_ORIGIN,
  contentType = 'application/json',
  bindings = env,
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

async function refused(response: Response, status: number) {
  expect(response.status).toBe(status)
  expect(await response.json()).toEqual({ error: expect.any(String) })
  expect(run).not.toHaveBeenCalled()
}

async function untranslated(response: Response) {
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ translated: false })
}

test('Given a public Japanese page and an English reader, When its sentences are posted, Then the translation comes back, never to be cached', async () => {
  const response = await post({ body: page(['最初の文', '次の文']) })
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({
    translated: true,
    texts: ['EN: 最初の文', 'EN: 次の文'],
  })
  expect(run).toHaveBeenCalledTimes(1)
})

test.each([
  { condition: 'more sentences than the cap', texts: ['一', '二', '三', '四'] },
  { condition: 'a sentence longer than the cap', texts: ['文'.repeat(21)] },
  {
    condition: 'sentences longer in total than the cap',
    texts: ['一'.repeat(20), '二'.repeat(20), '三'],
  },
])(
  'F50-AC19 F50-AC20: Given $condition, When posted, Then the request is refused with 413 and the model is not asked',
  async ({ texts }) => {
    await refused(await post({ body: page(texts) }), 413)
  },
)

test.each(['{', '{"target":"en"}', '{"target":"fr","texts":["文"]}', page([])])(
  'Given a body that is not the expected JSON, When posted, Then the request is refused with 400',
  async (body) => {
    await refused(await post({ body }), 400)
  },
)

test('Given a request from another origin, When posted, Then it is refused with 403', async () => {
  await refused(await post({ origin: 'https://another.example' }), 403)
})

test('Given a request that is not application/json, When posted, Then it is refused with 415', async () => {
  await refused(await post({ contentType: 'text/plain' }), 415)
})

test('Given no TRANSLATION_LIMITS, When a page is posted, Then nothing is translated and the model is not asked', async () => {
  await untranslated(
    await post({ bindings: { ...env, TRANSLATION_LIMITS: undefined } }),
  )
  expect(run).not.toHaveBeenCalled()
})

test.each(['alice/draft', 'missing/talk', 'alice/invalid!'])(
  'Given a slide that is not public, When its page is posted, Then nothing is translated and the model is not asked',
  async (path) => {
    await untranslated(await post({ path }))
    expect(run).not.toHaveBeenCalled()
  },
)

test('F50-AC18: Given a model that fails, When a page is posted, Then the answer is 200 with no translation', async () => {
  run.mockRejectedValueOnce(new Error('Model failed'))
  await untranslated(await post())
  expect(run).toHaveBeenCalledTimes(1)
})

test('F50-AC18: Given no AI binding, When a page is posted, Then the answer is 200 with no translation', async () => {
  const { AI, ...bindings } = env
  await untranslated(await post({ bindings: bindings as Env }))
  expect(run).not.toHaveBeenCalled()
})
