import { DomUtils, parseDocument } from 'htmlparser2'
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
import {
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { createTranslationChoice } from '../share/translation-choice-client'
import { createTranslationSource } from '../share/viewer-translation-source-client'
import { getPlatformProxy } from '../test-platform'
import { watchArticleTranslation } from './article-translation-client'
import { autosaveArticle, keepArticle, readArticle } from './store'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const caps = { maxSentences: 5, maxSentenceChars: 80, maxTotalChars: 200 }
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
  TRANSLATION_LIMITS: {
    uncheckedSentencesAccepted: true,
    monthlyBudgetUnits: 100,
    authorMonthlyBudgetUnits: 100,
    unitsPerMillionChars: 1,
    authorWindowSeconds: 60,
    authorPagesPerWindow: 10,
    ...caps,
  },
} as unknown as Env
const body = '公開中の本文'
const draftBody = '未反映の編集'
let owner = ''

beforeAll(async () => {
  await applyMigrations(db)
  owner = await signIn(env)
  await seedPublic(db, 'talk', 1, 'Talk')
  await keepArticle(db, {
    deckId: 'talk',
    body,
    status: 'published',
    citations: [],
    now: 5,
  })
  const stored = await readArticle(db, 'talk')
  await autosaveArticle(db, {
    deckId: 'talk',
    body: draftBody,
    known: stored!.revision,
    now: 6,
  })
  expect(await readArticle(db, 'talk')).toMatchObject({
    status: 'published',
    body,
    draftBody,
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
})
afterAll(() => platform.dispose())

test.each(['anonymous reader', 'author'])(
  'F50-AC105 F50-AC106: Given a pending edit, When the %s opens the public viewer, Then only published text is marked and requested',
  async (reader) => {
    const response = await server.fetch(
      new Request(TEST_ORIGIN + '/@owner/talk?lang=en', {
        headers: { Cookie: reader === 'author' ? owner : '' },
      }),
      env,
    )
    expect(response.status).toBe(200)
    const html = await response.text()
    expect(html).not.toContain(draftBody)
    const root = DomUtils.findOne(
      (el) => 'data-article-translation' in el.attribs,
      parseDocument(html).children,
    )
    if (!root) throw new Error('Missing translatable article')
    const spans = DomUtils.findAll(
      (el) => el.name === 'span' && 'data-article-piece' in el.attribs,
      root.children,
    )
    expect(spans.map((span) => DomUtils.textContent(span))).toEqual([body])

    // Supply viewport and DOM methods around the actual response nodes.
    vi.stubGlobal('Text', spans[0].firstChild!.constructor)
    vi.stubGlobal(
      'window',
      Object.assign(new EventTarget(), { innerHeight: 800 }),
    )
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        observe() {}
        disconnect() {}
      },
    )
    const send = vi.fn(async () => Response.json({ translated: false }))
    vi.stubGlobal('fetch', send)
    const article = {
      querySelectorAll: () => spans,
      contains: (node: unknown) =>
        spans.some((span) => span.firstChild === node),
      getBoundingClientRect: () => ({ top: 100, bottom: 200 }),
      hasAttribute: (name: string) => name in root.attribs,
      removeAttribute: (name: string) => delete root.attribs[name],
    }
    const viewer = {
      isConnected: true,
      contains: (node: unknown) => node === article,
      querySelector: () => article,
    } as unknown as Element
    const endpoint = '/api/public/translations/owner/talk'
    const stop = watchArticleTranslation(viewer, {
      source: createTranslationSource(endpoint, 'en'),
      choice: createTranslationChoice(),
      target: 'en',
      caps,
    })
    stop?.()
    expect(send).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledWith(
      endpoint,
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ target: 'en', texts: [body] }),
      }),
    )
  },
)
