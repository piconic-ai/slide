// The model is a stand-in; this suite does not show that Workers AI works.
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from 'vitest'
import { getPlatformProxy } from 'wrangler'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
import {
  INVITED_ID,
  OWNER_ID,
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
const env = {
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
} satisfies Env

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
  bindings = env as Env,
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

async function translated(response: Response, texts: string[]) {
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ translated: true, texts })
}

function withLimits(overrides: Partial<typeof env.TRANSLATION_LIMITS>): Env {
  return {
    ...env,
    TRANSLATION_LIMITS: { ...env.TRANSLATION_LIMITS, ...overrides },
  }
}

describe('stored translations and usage', () => {
  beforeAll(async () => {
    await seedPublic(env.DB, 'second', 1, 'Second')
    await signIn(env, 'bob', { id: INVITED_ID })
    await seedPublic(env.DB, 'bob-talk', 1, 'Bob Talk', INVITED_ID)
  })

  beforeEach(async () => {
    await env.DB.prepare('DELETE FROM translation_usage').run()
  })

  test('F50-AC11: Given a page translated for one slide, When another public slide posts the same sentences, Then the same texts come back and the model was asked once', async () => {
    const body = page(['共通', '次'])
    const expected = ['EN: 共通', 'EN: 次']
    await translated(await post({ body }), expected)
    await translated(await post({ path: 'alice/second', body }), expected)
    expect(run).toHaveBeenCalledTimes(1)
  })

  test('F50-AC14: Given a month whose budget is used up, When a new page is posted, Then nothing is translated and the model is not asked', async () => {
    const bindings = withLimits({ monthlyBudgetYen: 0 })
    await untranslated(await post({ body: page(['月の新規']), bindings }))
    expect(run).not.toHaveBeenCalled()
  })

  test('F50-AC15: Given a month whose budget is used up, When a page translated before is posted, Then its translation comes back', async () => {
    const body = page(['月の保存分'])
    await translated(await post({ body }), ['EN: 月の保存分'])
    const bindings = withLimits({ monthlyBudgetYen: 0 })
    await translated(await post({ body, bindings }), ['EN: 月の保存分'])
    expect(run).toHaveBeenCalledTimes(1)
  })

  test("F50-AC16: Given an author at the cap of the window, When a new page of a slide of theirs is posted, Then nothing is translated, and a new page of another author's slide is translated", async () => {
    const bindings = withLimits({ authorPagesPerWindow: 1 })
    await translated(await post({ body: page(['一枚目']), bindings }), [
      'EN: 一枚目',
    ])
    const body = page(['二枚目'])
    await untranslated(await post({ path: 'alice/second', body, bindings }))
    expect(run).toHaveBeenCalledTimes(1)
    await translated(await post({ path: 'bob/bob-talk', body, bindings }), [
      'EN: 二枚目',
    ])
    expect(run).toHaveBeenCalledTimes(2)
  })

  test('F50-AC17: Given an author at the cap of the window, When a page of theirs translated before is posted, Then its translation comes back', async () => {
    const bindings = withLimits({ authorPagesPerWindow: 1 })
    const body = page(['作者の保存分'])
    await translated(await post({ body, bindings }), ['EN: 作者の保存分'])
    await translated(await post({ body, bindings }), ['EN: 作者の保存分'])
    expect(run).toHaveBeenCalledTimes(1)
  })

  test("Given a new page translated, When the ledger is read, Then it holds one row with the slide's author and the characters of the page, and a page answered from the store adds none", async () => {
    const body = page(['台帳', 'の記録'])
    const expected = ['EN: 台帳', 'EN: の記録']
    const ledger = env.DB.prepare(
      'SELECT owner_user_id, chars FROM translation_usage',
    )
    const rows = [{ owner_user_id: OWNER_ID, chars: 5 }]
    await translated(await post({ body }), expected)
    expect((await ledger.all()).results).toEqual(rows)
    await translated(await post({ body }), expected)
    expect((await ledger.all()).results).toEqual(rows)
  })
})
