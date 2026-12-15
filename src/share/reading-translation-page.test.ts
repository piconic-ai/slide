import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { DomUtils, parseDocument } from 'htmlparser2'
import { afterAll, beforeAll, expect, test } from 'vitest'
import server from '../app/routes'
import { keepArticle } from '../articles/store'
import { deployments } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'
import { pageKeyOf } from '../translations/page-key'
import { TRANSLATION_VERSION } from '../translations/prompt'
import { savePageTranslation } from '../translations/store'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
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
    maxSentences: 5,
    maxSentenceChars: 80,
    maxTotalChars: 200,
  },
} as unknown as Env

beforeAll(async () => {
  await applyMigrations(db)
  await signIn(env)
  await seedPublic(db, 'nihongo', 1, '日本語の発表')
})
afterAll(() => platform.dispose())

test.each([
  { id: 'F50-AC77', lang: 'en', enabled: true, held: true },
  { id: 'F50-AC93', lang: 'ja', enabled: true, held: false },
  { id: 'F50-AC93', lang: 'en', enabled: false, held: false },
])(
  '$id: Given Japanese slides with translation enabled=$enabled, When opened in $lang, Then the deck and vertical reading agree on holding frames ($held)',
  async ({ lang, enabled, held }) => {
    const response = await server.fetch(
      new Request(TEST_ORIGIN + '/@owner/nihongo?lang=' + lang),
      enabled
        ? env
        : ({ ...env, TRANSLATION_LIMITS: undefined } as unknown as Env),
    )
    expect(response.status).toBe(200)
    const nodes = parseDocument(await response.text()).children
    const deck = DomUtils.findOne((el) => el.attribs.id === 'deck', nodes)
    const reading = DomUtils.findOne(
      (el) => el.attribs.class === 'viewer-reading',
      nodes,
    )
    if (!deck || !reading) throw new Error('Missing deck or reading controls')
    expect('data-translation-hold' in deck.attribs).toBe(held)
    // Reading frames are created on opening, so the initial HTML carries their policy.
    expect(JSON.parse(reading.attribs['bf-p'])).toMatchObject({
      translationExpected: held,
    })
  },
)

test('F50-AC94: Given public Japanese slides with translation enabled and saved English translations, When an English reader requests the viewer, Then the response HTML keeps the original title, description, article and metadata', async () => {
  const title = '星空の観察'
  const description = '冬の星座を紹介します。'
  const body = '南の空にオリオン座を探しましょう。'
  const id = await seedPublic(db, 'stars', 1, title)
  await drizzle(db)
    .update(deployments)
    .set({ description })
    .where(eq(deployments.id, id))
  await keepArticle(db, {
    deckId: 'stars',
    body,
    status: 'published',
    citations: [],
    now: 5,
  })
  const translations = [
    [title, 'Observing the night sky'],
    [description, 'An introduction to winter constellations.'],
    [body, 'Look for Orion in the southern sky.'],
  ]
  for (const [original, translated] of translations) {
    const key = await pageKeyOf({
      sentences: [original],
      target: 'en',
      version: TRANSLATION_VERSION,
    })
    await savePageTranslation(db, {
      key,
      translation: { kind: 'translated', texts: [translated] },
      now: 6,
    })
  }

  const response = await server.fetch(
    new Request(TEST_ORIGIN + '/@owner/stars', {
      headers: { 'Accept-Language': 'en' },
    }),
    env,
  )
  expect(response.status).toBe(200)
  const html = await response.text()
  const nodes = parseDocument(html).children
  const deck = DomUtils.findOne((el) => el.attribs.id === 'deck', nodes)
  const translation = DomUtils.findOne(
    (el) => 'data-viewer-translation' in el.attribs,
    nodes,
  )
  if (!deck || !translation)
    throw new Error('Missing deck or translation controls')
  expect('data-translation-hold' in deck.attribs).toBe(true)
  expect(JSON.parse(translation.attribs['bf-p'])).toMatchObject({
    target: 'en',
  })

  const text = (tag: string, className?: string) =>
    DomUtils.findAll(
      (el) => el.name === tag && (!className || el.attribs.class === className),
      nodes,
    ).map((el) => DomUtils.textContent(el).trim())
  const meta = (attribute: string, name: string) =>
    DomUtils.findAll(
      (el) => el.name === 'meta' && el.attribs[attribute] === name,
      nodes,
    ).map((el) => el.attribs.content)
  expect(text('title')).toEqual([title + ' - @owner - slide.community'])
  expect(text('h1')).toEqual([title])
  expect(text('p', 'viewer-description')).toEqual([description])
  expect(text('div', 'article-text')).toEqual([body])
  expect(meta('name', 'description')).toEqual([description])
  expect(meta('property', 'og:title')).toEqual([title])
  expect(meta('property', 'og:description')).toEqual([description])
  for (const [, translated] of translations)
    expect(html).not.toContain(translated)
})
