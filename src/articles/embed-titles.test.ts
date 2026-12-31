import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import server from '../app/routes'
import { deployments } from '../db/schema'
import { renameHandle } from '../handles/store'
import type { Handle } from '../share/handle'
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
import { saveLinkedTranslation } from '../translations/deck-link-store'
import { pageKeyOf } from '../translations/page-key'
import { TRANSLATION_VERSION } from '../translations/prompt'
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

const rename = (title: string | null) =>
  drizzle(db)
    .update(deployments)
    .set({ title })
    .where(eq(deployments.deck_id, 'other'))

const write = (status: 'published' | 'draft') =>
  keepArticle(db, {
    deckId: 'talk',
    body: `${TEST_ORIGIN}/@reader/other/2`,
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
  await seedPublic(db, 'other', 2, '別の話', INVITED_ID)
  await write('published')
})
afterAll(() => platform.dispose())

/** What is written of the page of the other slides, and of the mark that leads back. */
async function opened(headers: Record<string, string>, on = env) {
  const request = new Request(TEST_ORIGIN + '/@owner/talk', { headers })
  const html = await (await server.fetch(request, on)).text()
  const embed = /<div class="article-embed"[\s\S]*?<\/div>/.exec(html)![0]
  const caption = /<p class="article-embed-caption">(.*?)<\/p>/.exec(embed)![1]!
  const mark = /<div[^>]*data-translation-mark[^>]*>\s*<button[^>]*>/.exec(html)
  const asked =
    / data-translation-handle="([^"]*)" data-translation-slug="other"/.exec(
      embed,
    )?.[1]
  return {
    caption: caption.replace(/<[^>]*>/g, ''),
    own: /<span class="article-embed-title" data-own-words="([^"]*)"/.exec(
      caption,
    )?.[1],
    label: / aria-label="([^"]*)"/.exec(embed)![1],
    // Nobody asks without the part of the page that does.
    asksOf: html.includes('EmbedTitles_article') ? asked : undefined,
    isMarked: !!mark && !/ (?:hidden|disabled|data-idle)/.test(mark[0]),
  }
}
const inEnglish = { 'Accept-Language': 'en' }
const asItIs = {
  caption: '“別の話” by @reader, page 2',
  own: undefined,
  label: 'Open page 2 of “別の話” by @reader',
  asksOf: undefined,
  isMarked: false,
}

async function keepTitle(
  title = '別の話',
  text = 'Another <talk>',
  target: 'ja' | 'en' = 'en',
) {
  const key = await pageKeyOf({
    sentences: [title],
    target,
    version: TRANSLATION_VERSION,
  })
  const translation = { kind: 'translated', texts: [text] } as const
  await saveLinkedTranslation(db, { deckId: 'other', key, translation, now: 1 })
}

test('F50-AC320: Given an article with a page of other slides, When it is opened in English before and after somebody has seen their title in it, Then the browser is to ask for the title, and has it from the start afterwards', async () => {
  expect(await opened(inEnglish)).toEqual({
    ...asItIs,
    asksOf: 'reader',
  })
  await keepTitle()
  expect(await opened(inEnglish)).toEqual({
    caption: '“Another &lt;talk&gt;” by @reader, page 2',
    own: '別の話',
    label: 'Open page 2 of “Another &lt;talk&gt;” by @reader',
    asksOf: undefined,
    isMarked: true,
  })
})

test('F50-AC320: Given such an article, When it is opened in the language of the title or by who tells none, or is a draft, Then the title is as it is and nothing is asked for', async () => {
  await keepTitle()
  const inJapanese = {
    ...asItIs,
    caption: '@readerさんの『別の話』2 ページ',
    label: '@readerさんの『別の話』2 ページを開く',
  }
  expect(await opened({ 'Accept-Language': 'ja' })).toEqual(inJapanese)
  expect(await opened({})).toEqual(inJapanese)
  await write('draft')
  expect(await opened({ ...inEnglish, Cookie: owner })).toEqual(asItIs)
})

test('F50-AC320: Given a title in English that is kept in Japanese, When the article is opened in Japanese and by who tells no language, Then only the first has it translated', async () => {
  await rename('Circuits')
  await keepTitle('Circuits', '回路', 'ja')
  const { caption, own } = await opened({ 'Accept-Language': 'ja' })
  expect([caption, own]).toEqual(['@readerさんの『回路』2 ページ', 'Circuits'])
  expect(await opened({})).toMatchObject({
    caption: '@readerさんの『Circuits』2 ページ',
    own: undefined,
    asksOf: undefined,
  })
})

test('F50-AC320, F30-AC7: Given such an article, When an operator has changed the handle of the author of the other slides, Then their title is asked for under the new one', async () => {
  const owner = { kind: 'person', id: INVITED_ID } as const
  const to = 'reader-new' as Handle
  expect(await renameHandle(db, { owner, to, now: 1000 })).toBe('renamed')
  expect((await opened(inEnglish)).asksOf).toBe('reader-new')
})

test('F50-AC320, F26-AC19: Given slides without a title, When the article is opened in English, Then their address stands for it, and nothing is asked for', async () => {
  await rename(null)
  expect(await opened(inEnglish)).toEqual({
    ...asItIs,
    caption: '“other” by @reader, page 2',
    label: 'Open page 2 of “other” by @reader',
  })
})

test.each([
  ['the article', OWNER_ID],
  ['the other slides', INVITED_ID],
])(
  'F50-AC320: Given a kept title, When the author of %s stops translation, Then it is as it is, and is not asked for',
  async (_, author) => {
    await keepTitle()
    await setTranslationAllowed(db, author, false, 1)
    expect(await opened(inEnglish)).toEqual(asItIs)
  },
)
