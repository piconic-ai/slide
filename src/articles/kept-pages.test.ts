import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import server from '../app/routes'
import { counting } from '../cost/test-counting'
import { keepCover, keepPage } from '../covers/test-kept-cover'
import { decks, deployments } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  INVITED_ID,
  OWNER_ID,
  resetTables,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'
import { setTranslationAllowed } from '../translations/author-setting-store'
import { keepArticle } from './store'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const env = {
  ...testEnv(platform.env),
  TRANSLATED_COVER_SHOTS: 'on',
  TRANSLATION_STREAM: 'on',
  TRANSLATION_LIMITS: {
    uncheckedSentencesAccepted: true,
    monthlyBudgetUnits: 100,
    authorMonthlyBudgetUnits: 100,
    unitsPerMillionChars: 100,
    authorWindowSeconds: 60,
    authorPagesPerWindow: 10,
    maxSentences: 10,
    maxSentenceChars: 100,
    maxTotalChars: 1000,
  },
} as unknown as Env
let owner: string
let other: string

const write = (status: 'published' | 'draft', pages = [2, 3]) =>
  keepArticle(db, {
    deckId: 'talk',
    body: pages.map((n) => `${TEST_ORIGIN}/@reader/other/${n}`).join('\n\n'),
    status,
    citations: [],
    now: 5,
  })

beforeAll(() => applyMigrations(db))
beforeEach(async () => {
  await resetTables(db)
  owner = await signIn(env)
  await signIn(env, 'reader', { id: INVITED_ID })
  // Nothing else on the page is in another language.
  await seedPublic(db, 'talk', 1, 'Talk')
  other = await seedPublic(db, 'other', 2, 'Other', INVITED_ID)
  await write('published')
  // The cover of the slides is none of their pages.
  await keepCover(env, 'other', other, 'en')
  await keepPage(env, 'other', other, 2, 'en')
})
afterAll(() => platform.dispose())

/** The pictures in the article, and whether the mark that leads back is there. */
async function opened(headers: Record<string, string>, on = env) {
  const request = new Request(TEST_ORIGIN + '/@owner/talk', { headers })
  const html = await (await server.fetch(request, on)).text()
  const article = /<section class="viewer-article"[\s\S]*?<\/section>/.exec(
    html,
  )
  const mark = /<div[^>]*data-translation-mark[^>]*>\s*<button[^>]*>/.exec(html)
  return {
    pictures: Array.from(
      article![0].matchAll(/<img data-cover src="([^"]*)"/g),
      ([, src]) => src,
    ),
    isMarked: !!mark && !/ (?:hidden|disabled|data-idle)/.test(mark[0]),
  }
}
const inEnglish = { 'Accept-Language': 'en' }
const own = () => [2, 3].map((page) => `/covers/${other}/${page}.jpg`)

test('F50-AC316: Given an article with two pages of other slides, one of them kept in English, When it is opened in English, Then that one is in English from the start, and the mark that leads back is there', async () => {
  expect(await opened(inEnglish)).toEqual({
    pictures: [`/covers/en/${other}/2.jpg`, own()[1]],
    isMarked: true,
  })
})

test('F50-AC316: Given such an article, When it is opened in Japanese, by who tells no language, or where pictures are not translated, Then the pages are as they are', async () => {
  const asTheyAre = { pictures: own(), isMarked: false }
  expect(await opened({ 'Accept-Language': 'ja' })).toEqual(asTheyAre)
  // Who tells none has the page in Japanese, and the slides as they are all the same.
  await keepPage(env, 'other', other, 2, 'ja')
  expect(await opened({})).toEqual(asTheyAre)
  const off = { ...env, TRANSLATED_COVER_SHOTS: '' } as unknown as Env
  expect(await opened(inEnglish, off)).toEqual(asTheyAre)
})

test('F50-AC316: Given a page after the last that is taken, When the article is opened in English, Then the cover stands for it, as it does for everybody', async () => {
  await write('published', [2, 250])
  expect((await opened(inEnglish)).pictures).toEqual([
    `/covers/en/${other}/2.jpg`,
    `/covers/${other}.jpg`,
  ])
})

test('F50-AC316: Given an article with one page of other slides, When many more of theirs are kept, Then no more is read for it', async () => {
  await write('published', [2])
  const rowsRead = async () => {
    const counted = counting(env)
    try {
      await opened(inEnglish, counted.env)
      return counted.usage.d1RowsRead
    } finally {
      counted.restore()
    }
  }
  const before = await rowsRead()
  for (let page = 3; page < 43; page++)
    await keepPage(env, 'other', other, page, 'en')
  expect(await rowsRead()).toBe(before)
})

test('F50-AC316: Given a draft, When its author opens it in English, Then the pages are as they are', async () => {
  await write('draft')
  expect(await opened({ ...inEnglish, Cookie: owner })).toEqual({
    pictures: own(),
    isMarked: false,
  })
})

test('F50-AC316, F50-AC296: Given slides with Japanese in their title, When the article is opened in Japanese, Then a page of them is as it is, as others of them are not asked for', async () => {
  const titled = drizzle(db)
    .update(deployments)
    .set({ title: '別の話' })
    .where(eq(deployments.id, other))
  await keepPage(env, 'other', other, 2, 'ja')
  const inJapanese = { 'Accept-Language': 'ja' }
  expect((await opened(inJapanese)).pictures).toEqual([
    `/covers/ja/${other}/2.jpg`,
    own()[1],
  ])
  await titled
  expect((await opened(inJapanese)).pictures).toEqual(own())
})

test('F50-AC316, F50-AC299: Given such an article, When its author or that of the other slides stops translation, or these are withdrawn, Then nothing is shown in English any more', async () => {
  await setTranslationAllowed(db, OWNER_ID, false, 1)
  expect((await opened(inEnglish)).pictures).toEqual(own())
  await setTranslationAllowed(db, OWNER_ID, true, 2)
  expect((await opened(inEnglish)).pictures).not.toEqual(own())
  await setTranslationAllowed(db, INVITED_ID, false, 3)
  expect((await opened(inEnglish)).pictures).toEqual(own())
  await drizzle(db)
    .update(decks)
    .set({ public_deployment_id: null })
    .where(eq(decks.id, 'other'))
  expect((await opened(inEnglish)).pictures).toEqual([])
})
