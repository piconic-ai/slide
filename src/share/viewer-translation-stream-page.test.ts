import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { DomUtils, parseDocument } from 'htmlparser2'
import { afterAll, beforeAll, expect, test } from 'vitest'
import server from '../app/routes'
import { deployments } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  OWNER_ID,
  seedDeck,
  seedDeployment,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'
import { setTranslationAllowed } from '../translations/author-setting-store'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const base = testEnv(platform.env)
const env: Env = {
  ...base,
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
}
const title = '星空の観察'
const description = '冬の星座を紹介します。'
let owner = ''

beforeAll(async () => {
  await applyMigrations(db)
  owner = await signIn(env)
  const id = await seedPublic(db, 'talk', 1, title)
  await drizzle(db)
    .update(deployments)
    .set({ description })
    .where(eq(deployments.id, id))
  await seedDeck(db, 'draft')
  await seedDeployment(db, 'draft')
})
afterAll(() => platform.dispose())

async function view(value: string, settings = env, slug = 'talk', cookie = '') {
  const flag = await getPlatformProxy<Pick<Env, 'TRANSLATION_STREAM'>>({
    persist: false,
    worker: { env: { TRANSLATION_STREAM: { type: 'text', value } } },
  })
  try {
    const response = await server.fetch(
      new Request(TEST_ORIGIN + '/@owner/' + slug + '?lang=en', {
        headers: { Cookie: cookie },
      }),
      { ...settings, TRANSLATION_STREAM: flag.env.TRANSLATION_STREAM },
    )
    expect(response.status).toBe(200)
    return await response.text()
  } finally {
    await flag.dispose()
  }
}

test.each([
  { flag: '', enabled: false },
  { flag: 'on', enabled: true },
  { flag: 'owner/talk,private/other', enabled: true },
  { flag: 'private/other', enabled: false },
  { flag: '@owner/talk', enabled: false },
])(
  'F50-AC289: Given flag "$flag", When the English viewer opens, Then its HTML keeps the original texts, there to read, and only legacy decks are held',
  async ({ flag, enabled }) => {
    const html = await view(flag)
    const nodes = parseDocument(html).children
    const part = DomUtils.findOne(
      (node) => 'data-translation-mark' in node.attribs,
      nodes,
    )
    if (!part) throw new Error('Missing translation part')
    const props = JSON.parse(part.attribs['bf-p'])
    expect(props.endpoint).toBe('/api/public/translations/owner/talk')
    expect(props.stream).toBe(enabled ? true : undefined)
    expect(html).not.toContain('private/other')
    const deck = DomUtils.findOne((node) => node.attribs.id === 'deck', nodes)
    expect(deck?.attribs['data-translation-hold']).toBe(
      enabled ? undefined : '',
    )
    const heading = DomUtils.findOne((node) => node.name === 'h1', nodes)
    const summary = DomUtils.findOne(
      (node) => node.attribs.class === 'viewer-description',
      nodes,
    )
    if (!heading || !summary) throw new Error('Missing title or description')
    for (const { attribs } of [heading, summary]) {
      expect(attribs['data-translatable']).toBe('')
      expect(attribs).not.toHaveProperty('data-translation-hold')
    }
    expect(DomUtils.textContent(heading)).toBe(title)
    expect(DomUtils.textContent(summary)).toBe(description)
  },
)

function expectDisabled(html: string) {
  expect(html).not.toContain('data-translation-mark')
  expect(html).not.toMatch(/<iframe\b[^>]*data-translation-hold/)
  expect(html).not.toContain('data-translatable')
}

test('F50-AC102: Given streaming is on, When the owner previews a draft, Then translation stays disabled', async () => {
  const html = await view('on', env, 'draft', owner)
  expect(html).toContain('data-owner-launch')
  expectDisabled(html)
})

test('F50-AC214: Given streaming is on without translation limits, When the viewer opens, Then it keeps the original without translation', async () => {
  const html = await view('on', base)
  expect(html).toContain(title)
  expectDisabled(html)
})

test('F50-AC214: Given the author opted out, When the viewer opens with streaming on, Then it keeps the original without translation', async () => {
  await setTranslationAllowed(db, OWNER_ID, false, 1)
  try {
    const html = await view('on')
    expect(html).toContain(description)
    expectDisabled(html)
  } finally {
    await setTranslationAllowed(db, OWNER_ID, true, 2)
  }
})
