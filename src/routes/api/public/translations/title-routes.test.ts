// The model is a stand-in. Selected tests also delay or fail D1 reads.
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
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
import { getPlatformProxy } from '../../../../test-platform'
import { setTranslationAllowed } from '../../../../translations/author-setting-store'
import { MIN_CHARS_PER_PAGE } from '../../../../translations/limits'
import type { ChatMessage } from '../../../../translations/prompt'
import { modelLines, readModelInput } from '../../../../translations/test-model'
import { maxBodyBytes } from '../../../../translations/receive-caps'

const alice = { handle: 'alice', slug: 'intro', title: '入門' }
const bob = { handle: 'bob', slug: 'next', title: '続'.repeat(101) }
const same = { handle: 'bob', slug: 'same', title: ' 入門 ' }
const failed = { ...alice, slug: 'failed', title: '失敗' }
const original = { translated: false }
const translated = (title: string) => ({
  translated: true,
  texts: ['EN: ' + title],
})

const run = vi.fn(
  async (_model: string, input: { messages: readonly ChatMessage[] }) => {
    const { target, pages } = readModelInput(input.messages)
    if (pages.some(({ texts }) => texts.includes(failed.title)))
      throw new Error('Model failed')
    const content = modelLines(
      pages,
      target === 'en' ? 'ja' : 'en',
      (text) => target.toUpperCase() + ': ' + text,
    )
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
    maxSentences: 8,
    maxSentenceChars: 120,
    maxTotalChars: 240,
  },
} satisfies Env
const db = env.DB

beforeAll(async () => {
  await applyMigrations(db)
  await signIn(env, 'alice')
  await signIn(env, 'bob', { id: INVITED_ID })
  await seedPublic(db, alice.slug, 1, alice.title)
  await seedPublic(db, failed.slug, 1, failed.title)
  await seedPublic(db, bob.slug, 1, bob.title, INVITED_ID)
  await seedPublic(db, same.slug, 1, same.title, INVITED_ID)
  await seedPublic(db, 'fallback', 1, null)
  await seedDeck(db, 'draft')
  await seedDeployment(db, 'draft')
  await seedDeck(db, 'external')
  const url = 'https://slides.example/talk'
  await db
    .prepare(
      'INSERT INTO external_slides (deck_id, source_url, normalized_url, title, published_at, frame_refusal) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .bind('external', url, url, alice.title, 123, 'x-frame-options')
    .run()
})

beforeEach(async () => {
  await db.prepare('DELETE FROM deck_translations').run()
  await db.prepare('DELETE FROM page_translations').run()
  await db.prepare('DELETE FROM translation_usage').run()
  run.mockClear()
})
afterAll(() => platform.dispose())

const batch = (items: (typeof alice)[]) =>
  JSON.stringify({ target: 'en', items })

async function post({
  path = 'titles',
  body = batch([alice]),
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

async function titles(items: (typeof alice)[], bindings: Env = env) {
  const response = await post({ body: batch(items), bindings })
  expect(response.status).toBe(200)
  return response.json()
}

async function ledger() {
  const rows = await db
    .prepare(
      'SELECT owner_user_id, chars FROM translation_usage ORDER BY chars',
    )
    .all()
  return rows.results
}

test.each([
  { origin: 'https://another.example', status: 403 },
  { contentType: 'text/plain', status: 415 },
  { body: '{', status: 400 },
  { body: batch([]), status: 400 },
  { body: batch([alice, { ...bob, title: '文'.repeat(121) }]), status: 413 },
  {
    body: ' '.repeat(maxBodyBytes(env.TRANSLATION_LIMITS)) + '{}',
    status: 413,
  },
])(
  'F50-AC133: Given invalid request %#, When posted, Then it returns $status without reservations',
  async ({ status, ...options }) => {
    const response = await post(options)
    expect(response.status).toBe(status)
    expect(await response.json()).toEqual({ error: expect.any(String) })
    expect(await ledger()).toEqual([])
    expect(run).not.toHaveBeenCalled()
  },
)

test('F50-AC125 F50-AC133: Given a 200-sentence cap, When 41 duplicates are posted, Then the request returns 413 before processing', async () => {
  const bindings = {
    ...env,
    TRANSLATION_LIMITS: { ...env.TRANSLATION_LIMITS, maxSentences: 200 },
  }
  const response = await post({ body: batch(Array(41).fill(alice)), bindings })
  expect(response.status).toBe(413)
  expect(await ledger()).toEqual([])
  expect(run).not.toHaveBeenCalled()
})

test('F50-AC133: Given disabled translation, When invalid JSON is posted, Then the whole request falls back', async () => {
  const bindings = { ...env, TRANSLATION_LIMITS: undefined }
  const response = await post({ body: '{', bindings })
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual(original)
  expect(run).not.toHaveBeenCalled()
})

test('F50-AC127 F50-AC132: Given two authors and a model failure, When posted together, Then successes stay in order and every reservation counts', async () => {
  expect(await titles([bob, failed, alice])).toEqual({
    results: [translated(bob.title), original, translated(alice.title)],
  })
  expect(run).toHaveBeenCalledTimes(3)
  expect(await ledger()).toEqual([
    { owner_user_id: OWNER_ID, chars: MIN_CHARS_PER_PAGE },
    { owner_user_id: OWNER_ID, chars: MIN_CHARS_PER_PAGE },
    { owner_user_id: INVITED_ID, chars: 101 },
  ])
})

test('F50-AC127 F50-AC132: Given duplicate failures, When posted together, Then only one attempt is charged', async () => {
  expect(await titles([failed, alice, failed])).toEqual({
    results: [original, translated(alice.title), original],
  })
  expect(run).toHaveBeenCalledTimes(2)
  expect(await ledger()).toHaveLength(2)
})

test('F50-AC128 F50-AC131: Given a stale title before matching duplicates, When all normalize alike, Then only exact matches share the result in input order', async () => {
  const stale = { ...alice, title: same.title }
  const saved = translated(alice.title)
  expect(await titles([stale, same, alice, stale, alice])).toEqual({
    results: [original, saved, saved, original, saved],
  })
  expect(await ledger()).toEqual([
    { owner_user_id: INVITED_ID, chars: MIN_CHARS_PER_PAGE },
  ])
})

test.each([{ texts: ['   '] }, { texts: ['one', 'two'] }])(
  'F50-AC127: Given model texts $texts, When the next author succeeds, Then only the invalid answer falls back',
  async ({ texts }) => {
    const content = JSON.stringify({ page: 1, source: 'ja', texts })
    run.mockResolvedValueOnce({ choices: [{ message: { content } }] })
    expect(await titles([alice, same])).toEqual({
      results: [original, translated(alice.title)],
    })
    expect(run).toHaveBeenCalledTimes(2)
  },
)

function withDeckReads(
  read: (slug: string, query: () => Promise<unknown[]>) => Promise<unknown[]>,
) {
  return {
    ...env,
    DB: {
      // The request entry opens a session (F51); keep its queries here.
      withSession() {
        return this
      },
      batch: db.batch.bind(db),
      prepare(sql: string) {
        const statement = db.prepare(sql)
        if (!sql.includes('accounts')) return statement
        return {
          bind(...params: unknown[]) {
            return {
              raw() {
                return read(String(params[0]), () =>
                  statement.bind(...params).raw(),
                )
              },
            }
          },
        }
      },
    } as unknown as D1Database,
  }
}

test('F50-AC127: Given a failing public deck lookup, When another author shares the key, Then only the failed lookup falls back', async () => {
  const bindings = withDeckReads(async (slug, query) => {
    if (slug === alice.slug) throw new Error('Lookup failed')
    return query()
  })
  expect(await titles([alice, same], bindings)).toEqual({
    results: [original, translated(alice.title)],
  })
  expect(run).toHaveBeenCalledTimes(1)
})

function waitForFour() {
  const gate = Promise.withResolvers<void>()
  let active = 0
  let peak = 0
  return {
    peak: () => peak,
    async wait<T>(execute: () => Promise<T>) {
      active++
      peak = Math.max(peak, active)
      if (active === 4) gate.resolve()
      try {
        await gate.promise
        return await execute()
      } finally {
        active--
      }
    },
  }
}

test('F50-AC131: Given five keys and a repeated key, When lookups and model calls wait, Then at most four overlap and the repeated key runs in order', async () => {
  const others = Array.from({ length: 4 }, (_, index) => ({
    ...alice,
    slug: 'extra-' + index,
    title: '資料' + index,
  }))
  for (const item of others) await seedPublic(db, item.slug, 1, item.title)
  const reads = waitForFour()
  const calls = waitForFour()
  const order: string[] = []
  const bindings = {
    ...withDeckReads((slug, query) => {
      if (slug === same.slug || slug === alice.slug) order.push(slug)
      return reads.wait(query)
    }),
    AI: {
      async run(...args: Parameters<typeof run>) {
        return calls.wait(() => run(...args))
      },
    } as unknown as Env['AI'],
  }
  const saved = translated(alice.title)
  expect(await titles([same, ...others, alice], bindings)).toEqual({
    results: [saved, ...others.map((item) => translated(item.title)), saved],
  })
  expect(reads.peak()).toBe(4)
  expect(calls.peak()).toBe(4)
  expect(order).toEqual([same.slug, alice.slug])
  expect(run).toHaveBeenCalledTimes(5)
})

test('F50-AC129 F50-AC263: Given external, private and invalid items beside a public title, When posted, Then only the public title is translated', async () => {
  const items = [
    { ...alice, slug: 'external' },
    { ...alice, slug: 'draft' },
    { ...alice, handle: '!' },
    { ...alice, slug: '!' },
    alice,
  ]
  expect(await titles(items)).toEqual({
    results: [original, original, original, original, translated(alice.title)],
  })
  expect(await linkedDeckIds(db, [alice.title])).toEqual(['intro'])
  expect(run).toHaveBeenCalledTimes(1)
})

test('F50-AC129: Given a fallback slug and a real title equal to its slug, When posted, Then only the real title is translated', async () => {
  await seedPublic(db, 'actual', 1, 'actual')
  const items = ['fallback', 'actual'].map((slug) => ({
    handle: 'alice',
    slug,
    title: slug,
  }))
  const body = JSON.stringify({ target: 'ja', items })
  const response = await post({ body })
  expect(await response.json()).toEqual({
    results: [original, { translated: true, texts: ['JA: actual'] }],
  })
  expect(run).toHaveBeenCalledTimes(1)
})

test('F50-AC128: Given a stored title, When the slide is renamed, Then the old display cannot retrieve the translation', async () => {
  const old = { ...alice, slug: 'renamed' }
  const id = await seedPublic(db, old.slug, 1, old.title)
  expect(await titles([old])).toEqual({ results: [translated(old.title)] })
  await db
    .prepare('UPDATE deployments SET title = ? WHERE id = ?')
    .bind('改題', id)
    .run()
  expect(await titles([old, { ...old, title: ' 改題' }])).toEqual({
    results: [original, original],
  })
  expect(run).toHaveBeenCalledTimes(1)
})

test('F50-AC129: Given a saved translation, When publication stops, Then the title loses access to the saved translation', async () => {
  const paused = { ...alice, slug: 'paused' }
  await seedPublic(db, paused.slug, 1, paused.title)
  const saved = translated(alice.title)
  expect(await titles([paused])).toEqual({ results: [saved] })
  await db
    .prepare(
      'UPDATE decks SET paused_at = 2, resume_deployment_id = public_deployment_id, public_deployment_id = NULL WHERE id = ?',
    )
    .bind(paused.slug)
    .run()
  expect(await titles([paused, alice])).toEqual({ results: [original, saved] })
  expect(run).toHaveBeenCalledTimes(1)
})

test('F50-AC130: Given a stored title, When one author opts out, Then only the other author can reuse it', async () => {
  const saved = translated(alice.title)
  expect(await titles([alice])).toEqual({ results: [saved] })
  await setTranslationAllowed(db, OWNER_ID, false, 1)
  try {
    expect(await titles([same, alice, failed])).toEqual({
      results: [saved, original, original],
    })
    expect(run).toHaveBeenCalledTimes(1)
  } finally {
    await setTranslationAllowed(db, OWNER_ID, true, 2)
  }
})

test('F50-AC259: Given two decks with matching normalized titles, When one translates and the other reuses the result, Then both decks are linked', async () => {
  const saved = translated(alice.title)
  expect(await titles([alice])).toEqual({ results: [saved] })
  expect(await linkedDeckIds(db, [alice.title])).toEqual(['intro'])
  expect(await titles([same])).toEqual({ results: [saved] })
  expect(await linkedDeckIds(db, [alice.title])).toEqual(['intro', 'same'])
  expect(run).toHaveBeenCalledOnce()
})

test('F50-AC131: Given one normalized key, When authors repeat it, Then only the first author pays', async () => {
  const saved = translated(alice.title)
  expect(await titles([same, alice, same])).toEqual({
    results: [saved, saved, saved],
  })
  expect(run).toHaveBeenCalledTimes(1)
  expect(await ledger()).toEqual([
    { owner_user_id: INVITED_ID, chars: MIN_CHARS_PER_PAGE },
  ])
})

test('F50-AC130 F50-AC259: Given an exhausted author, When a second author requests the same key, Then the second can pay and the first can reuse it', async () => {
  const bindings = {
    ...env,
    TRANSLATION_LIMITS: { ...env.TRANSLATION_LIMITS, authorPagesPerWindow: 1 },
  }
  await titles([bob], bindings)
  const saved = translated(alice.title)
  const another = { ...same, slug: 'another' }
  await seedPublic(
    db,
    'another-deck',
    1,
    another.title,
    INVITED_ID,
    another.slug,
  )
  expect(await titles([same, another, alice, same], bindings)).toEqual({
    results: [saved, saved, saved, saved],
  })
  expect(await linkedDeckIds(db, [alice.title])).toEqual([
    'another-deck',
    'intro',
    'same',
  ])
  expect(await ledger()).toEqual([
    { owner_user_id: OWNER_ID, chars: MIN_CHARS_PER_PAGE },
    { owner_user_id: INVITED_ID, chars: 101 },
  ])
})

test.each(['viewer', 'list'])(
  'F50-AC131: Given a title saved by the %s, When both endpoints are used, Then one model call and one ledger row suffice',
  async (first) => {
    const viewer = async () => {
      const body = JSON.stringify({ target: 'en', texts: [alice.title] })
      const response = await post({ path: 'alice/intro', body })
      expect(await response.json()).toEqual(translated(alice.title))
    }
    const list = async () => {
      expect(await titles([alice])).toEqual({
        results: [translated(alice.title)],
      })
    }
    const order = first === 'viewer' ? [viewer, list] : [list, viewer]
    for (const request of order) await request()
    expect(run).toHaveBeenCalledTimes(1)
    expect(await ledger()).toHaveLength(1)
  },
)
