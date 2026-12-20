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
import { getPlatformProxy } from '../../../../test-platform'
import server from '../../../../app/routes'
import { applyMigrations } from '../../../../db/test-migrations'
import {
  INVITED_ID,
  OWNER_ID,
  linkedDeckIds,
  seedDeck,
  seedDeployment,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../../../../publication/test-support'
import { setTranslationAllowed } from '../../../../translations/author-setting-store'
import { MIN_CHARS_PER_PAGE } from '../../../../translations/limits'
import type { ChatMessage } from '../../../../translations/prompt'
import { modelLines, readModelInput } from '../../../../translations/test-model'
import { maxBodyBytes } from '../../../../translations/receive-caps'

const run = vi.fn(
  async (_model: string, input: { messages: ChatMessage[] }) => {
    const { pages } = readModelInput(input.messages)
    const content = modelLines(pages, 'ja', (text) => 'EN: ' + text)
    return { choices: [{ message: { content } }] }
  },
)

const platform = await getPlatformProxy<Env>({ persist: false })
const env = {
  ...testEnv(platform.env),
  AI: { run } as unknown as Env['AI'],
  TRANSLATION_LIMITS: {
    uncheckedSentencesAccepted: true,
    monthlyBudgetUnits: 1000,
    authorMonthlyBudgetUnits: 1000,
    unitsPerMillionChars: 100,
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
beforeEach(async () => {
  await env.DB.prepare('DELETE FROM deck_translations').run()
  await env.DB.prepare('DELETE FROM page_translations').run()
  await env.DB.prepare('DELETE FROM translation_usage').run()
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
  headers = {},
}: {
  path?: string
  origin?: string
  contentType?: string
  body?: string | ReadableStream<Uint8Array>
  bindings?: Env
  headers?: Record<string, string>
} = {}) {
  const url = new URL('/api/public/translations/' + path, TEST_ORIGIN)
  const response = await server.fetch(
    new Request(url, {
      ...{ duplex: 'half' },
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': contentType, ...headers },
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

test('F50-AC259: Given two public decks with the same page, When one translates and the other reuses it, Then both link to the same translation', async () => {
  await seedPublic(env.DB, 'twin-deck', 1, 'Twin', OWNER_ID, 'twin')
  const texts = ['こんにちは']
  const expected = { translated: true, texts: ['EN: こんにちは'] }
  expect(await (await post()).json()).toEqual(expected)
  expect(await linkedDeckIds(env.DB, texts)).toEqual(['talk'])
  expect(await (await post({ path: 'alice/twin' })).json()).toEqual(expected)
  expect(await linkedDeckIds(env.DB, texts)).toEqual(['talk', 'twin-deck'])
  expect(run).toHaveBeenCalledOnce()
})

async function expectNoTranslationWrites() {
  for (const table of ['page_translations', 'deck_translations']) {
    expect(await env.DB.prepare(`SELECT * FROM ${table}`).first()).toBeNull()
  }
}

test('F50-AC263: Given a public deck, When publication stops during translation, Then neither the late answer nor a link is stored', async () => {
  await seedPublic(env.DB, 'late', 1, 'Late')
  run.mockImplementationOnce(async (_, input) => {
    await env.DB.prepare(
      "UPDATE decks SET public_deployment_id = NULL WHERE id = 'late'",
    ).run()
    const { pages } = readModelInput(input.messages)
    return {
      choices: [
        { message: { content: modelLines(pages, 'ja', () => 'Hello') } },
      ],
    }
  })
  expect(await (await post({ path: 'alice/late' })).json()).toEqual({
    translated: true,
    texts: ['Hello'],
  })
  await expectNoTranslationWrites()
})

test('F50-AC7: Given a public Japanese page and an English reader, When its sentences are posted, Then the translation comes back, never to be cached', async () => {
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
  'F50-AC19: Given $condition, When posted, Then the request is refused with 413 and the model is not asked',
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

  test('F50-AC11: Given a page translated for one slide, When another public slide posts the same sentences, Then the same texts come back and the model was asked once', async () => {
    const body = page(['共通', '次'])
    const expected = ['EN: 共通', 'EN: 次']
    await translated(await post({ body }), expected)
    await translated(await post({ path: 'alice/second', body }), expected)
    expect(run).toHaveBeenCalledTimes(1)
  })

  test('F50-AC14: Given a month whose budget is used up, When a new page is posted, Then nothing is translated and the model is not asked', async () => {
    const bindings = withLimits({ monthlyBudgetUnits: 0 })
    await untranslated(await post({ body: page(['月の新規']), bindings }))
    expect(run).not.toHaveBeenCalled()
  })

  test('F50-AC15: Given a month whose budget is used up, When a page translated before is posted, Then its translation comes back', async () => {
    const body = page(['月の保存分'])
    await translated(await post({ body }), ['EN: 月の保存分'])
    const bindings = withLimits({ monthlyBudgetUnits: 0 })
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

  test("F50-AC26: Given an author at the monthly cap, When a new page of a slide of theirs is posted, Then nothing is translated, and a new page of another author's slide is translated", async () => {
    const bindings = withLimits({
      authorMonthlyBudgetUnits: 1,
      unitsPerMillionChars: 10_000,
    })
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

  test('F50-AC26: Given an author at the monthly cap, When a page of theirs translated before is posted, Then its translation comes back and the model is not asked again', async () => {
    const bindings = withLimits({
      authorMonthlyBudgetUnits: 1,
      unitsPerMillionChars: 10_000,
    })
    const body = page(['作者の保存分'])
    await translated(await post({ body, bindings }), ['EN: 作者の保存分'])
    await translated(await post({ body, bindings }), ['EN: 作者の保存分'])
    expect(run).toHaveBeenCalledTimes(1)
    await untranslated(await post({ body: page(['新しいページ']), bindings }))
    expect(run).toHaveBeenCalledTimes(1)
  })

  test("Given a new page translated, When the ledger is read, Then it holds one row with the slide's author and the charged characters, and a page answered from the store adds none", async () => {
    const body = page(['台帳', 'の記録'])
    const expected = ['EN: 台帳', 'EN: の記録']
    const ledger = env.DB.prepare(
      'SELECT owner_user_id, chars FROM translation_usage',
    )
    const rows = [{ owner_user_id: OWNER_ID, chars: MIN_CHARS_PER_PAGE }]
    await translated(await post({ body }), expected)
    expect((await ledger.all()).results).toEqual(rows)
    await translated(await post({ body }), expected)
    expect((await ledger.all()).results).toEqual(rows)
  })

  // Known gap, left to the owner: sentences are not checked against the
  // slide, so anyone can charge their translations to a public slide's author.
  // When the check is decided, this test changes to expect a refusal.
  test("Given sentences the slide does not hold, When they are posted to the slide's URL, Then they are translated and charged to the slide's author", async () => {
    const body = page(['このスライドには無い文'])
    await translated(await post({ body }), ['EN: このスライドには無い文'])
    const ledger = await env.DB.prepare(
      'SELECT owner_user_id FROM translation_usage',
    ).all()
    expect(ledger.results).toEqual([{ owner_user_id: OWNER_ID }])
  })
})

function throwingDatabase() {
  const prepare = vi.fn(() => {
    throw new Error('Database unavailable')
  })
  const db: D1Database = new Proxy(env.DB, {
    get(target, key) {
      // A read session (F51) must go through this stand-in too.
      if (key === 'withSession') return () => db
      return key === 'prepare' ? prepare : Reflect.get(target, key)
    },
  })
  return { bindings: { ...env, DB: db }, prepare }
}

test('F50-AC19: Given a body larger than the largest the caps allow, When posted with its length, Then it is refused with 413 without reading it', async () => {
  const { bindings, prepare } = throwingDatabase()
  const pull = vi.fn(
    (controller: ReadableStreamDefaultController<Uint8Array>) =>
      controller.close(),
  )
  const body = new ReadableStream({ pull }, { highWaterMark: 0 })
  const headers = {
    'Content-Length': String(maxBodyBytes(env.TRANSLATION_LIMITS) + 1),
  }
  await refused(await post({ bindings, headers, body }), 413)
  expect(pull).not.toHaveBeenCalled()
  expect(prepare).not.toHaveBeenCalled()
})

test('F50-AC19: Given a body of a stream with no length that grows past the largest allowed, When posted, Then it is refused with 413', async () => {
  const limit = maxBodyBytes(env.TRANSLATION_LIMITS)
  const cancel = vi.fn()
  const chunks = [new Uint8Array(limit), new Uint8Array(1)]
  const body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        const chunk = chunks.shift()
        if (chunk) controller.enqueue(chunk)
        else controller.close()
      },
      cancel,
    },
    { highWaterMark: 0 },
  )
  await refused(await post({ body }), 413)
  expect(cancel).toHaveBeenCalledTimes(1)
})

test('Given another origin and a body that is not JSON, When posted, Then the answer is 403, not 400', async () => {
  await refused(
    await post({ origin: 'https://another.example', body: '{' }),
    403,
  )
})

test('Given another origin and a content type that is not JSON, When posted, Then the answer is 403, not 415', async () => {
  await refused(
    await post({
      origin: 'https://another.example',
      contentType: 'text/plain',
    }),
    403,
  )
})

test('Given no TRANSLATION_LIMITS and a body that is not JSON and a database that throws, When posted, Then the answer is 200 with no translation', async () => {
  const { bindings, prepare } = throwingDatabase()
  const pull = vi.fn(
    (controller: ReadableStreamDefaultController<Uint8Array>) => {
      controller.enqueue(new TextEncoder().encode('{'))
      controller.close()
    },
  )
  const body = new ReadableStream({ pull }, { highWaterMark: 0 })
  await untranslated(
    await post({
      body,
      bindings: { ...bindings, TRANSLATION_LIMITS: undefined },
    }),
  )
  expect(pull).not.toHaveBeenCalled()
  expect(prepare).not.toHaveBeenCalled()
  expect(run).not.toHaveBeenCalled()
})

test('F50-AC19: Given a body over the caps and a database that throws, When posted, Then the answer is 413', async () => {
  const { bindings, prepare } = throwingDatabase()
  await refused(await post({ bindings, body: page(['文'.repeat(21)]) }), 413)
  expect(prepare).not.toHaveBeenCalled()
})

test('F50-AC263: Given a ready but unpublished slide, When its page is posted, Then no translation or link is written', async () => {
  await seedDeck(env.DB, 'unpublished')
  await seedDeployment(env.DB, 'unpublished', 'ready')
  await untranslated(await post({ path: 'alice/unpublished' }))
  await expectNoTranslationWrites()
  expect(run).not.toHaveBeenCalled()
})

test('F50-AC18: Given a database that throws when the slide is looked up, When a page is posted, Then the answer is 200 with no translation', async () => {
  const { bindings, prepare } = throwingDatabase()
  await untranslated(await post({ bindings }))
  expect(prepare).toHaveBeenCalled()
  expect(run).not.toHaveBeenCalled()
})

test('Given a model that fails, When a page is posted, Then the log holds only the fixed line, no sentence and no error text', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    run.mockRejectedValueOnce(new Error('Private model error'))
    await untranslated(await post({ body: page(['秘密の文']) }))
    expect(log).toHaveBeenCalledWith('Translation failed')
    expect(log.mock.calls).toEqual([['Translation failed']])
  } finally {
    log.mockRestore()
  }
})

test('F50-AC3: Given a slide an author registered from another place, When sentences are posted under its address, Then nothing is translated and the model is not asked', async () => {
  const source = 'https://slides.example/keynote'
  await seedDeck(env.DB, 'external-id', OWNER_ID, 'external-keynote')
  await env.DB.prepare(
    'INSERT INTO external_slides (deck_id, source_url, normalized_url, title, published_at, frame_refusal) VALUES (?, ?, ?, ?, ?, ?)',
  )
    .bind(
      'external-id',
      source,
      source,
      'External keynote',
      123,
      'x-frame-options',
    )
    .run()
  await untranslated(await post({ path: 'alice/external-keynote' }))
  expect(run).not.toHaveBeenCalled()
})

test('F50-AC29: Given a stored translation and an author who opted out, When a reader requests the same page, Then no translation is returned and the model is not asked', async () => {
  await translated(await post(), ['EN: こんにちは'])
  run.mockClear()
  await setTranslationAllowed(env.DB, OWNER_ID, false, 1)
  try {
    await untranslated(await post())
    expect(run).not.toHaveBeenCalled()
  } finally {
    await setTranslationAllowed(env.DB, OWNER_ID, true, 2)
  }
})
