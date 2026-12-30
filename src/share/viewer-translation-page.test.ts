import { DomUtils, parseDocument } from 'htmlparser2'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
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
import { japaneseOutside } from '../site/test-japanese'

import { setTranslationAllowed } from '../translations/author-setting-store'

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
let owner = ''

beforeAll(async () => {
  await applyMigrations(db)
  owner = await signIn(env)
  await seedPublic(db, 'talk', 1, 'Talk')
  await seedPublic(db, 'nihongo', 1, '日本語の発表')
  await seedDeck(db, 'draft')
  await seedDeployment(db, 'draft')
})
afterAll(() => platform.dispose())

async function view(path: string, environment = env, cookie = '') {
  const response = await server.fetch(
    new Request(TEST_ORIGIN + path, { headers: { Cookie: cookie } }),
    environment,
  )
  expect(response.status).toBe(200)
  return response.text()
}

function translationPart(page: string) {
  const part = DomUtils.findOne(
    (element) => 'data-translation-mark' in element.attribs,
    parseDocument(page).children,
  )
  if (!part) throw new Error('Missing translation mark')
  return part
}

test("F50-AC277: Given public slides and translation switched on, When a reader opens them in English, Then the page holds the translation mark with the endpoint of the slides, the reader's language and the caps, and its texts are in English", async () => {
  const page = await view('/@owner/talk?lang=en')
  const part = translationPart(page)
  expect(JSON.parse(part.attribs['bf-p'])).toMatchObject({
    endpoint: '/api/public/translations/owner/talk',
    target: 'en',
    notice: 'Auto-translated from Japanese',
    label: 'Automatic translation',
    ...caps,
  })
  const button = DomUtils.findOne((el) => el.name === 'button', part.children)
  expect(button?.attribs['aria-label']).toBe('Automatic translation')
  expect(japaneseOutside(page).join(' ')).not.toMatch(/自動翻訳|原文を表示/)
})

test('F50-AC277: Given the same slides, When a reader opens them in Japanese, Then the mark has a Japanese name and status message', async () => {
  const part = translationPart(await view('/@owner/talk?lang=ja'))
  expect(JSON.parse(part.attribs['bf-p'])).toMatchObject({
    target: 'ja',
    notice: '英語から自動翻訳',
    label: '自動翻訳',
    pending: '翻訳しています…',
  })
  const button = DomUtils.findOne((el) => el.name === 'button', part.children)
  expect(button?.attribs['aria-label']).toBe('自動翻訳')
})

test('F03-AC290: Given Japanese slides, When they are opened, Then the picture of their first page is there meanwhile, unless they are held back until they are in English', async () => {
  const has = async (lang: string, environment = env) =>
    (await view(`/@owner/nihongo?lang=${lang}`, environment)).includes(
      'first-picture',
    )
  expect(await has('ja')).toBe(true)
  expect(await has('en')).toBe(false)
  // Translated piece by piece they are seen in their own words first.
  const streaming = { ...env, TRANSLATION_STREAM: 'on' } as unknown as Env
  expect(await has('en', streaming)).toBe(true)
})

test('Given no TRANSLATION_LIMITS, When a reader opens public slides, Then the page holds no translation mark', async () => {
  const page = await view('/@owner/talk', {
    ...env,
    TRANSLATION_LIMITS: undefined,
  })
  expect(page).not.toContain('data-translation-mark')
})

test('Given the author opens their own slides that are not public, When the viewer is shown, Then the page holds no translation mark', async () => {
  const page = await view('/@owner/draft', env, owner)
  expect(page).toContain('data-owner-launch')
  expect(page).not.toContain('data-translation-mark')
})

test('F50-AC72: Given public slides and translation switched on, When their embed page is opened, Then it holds no translation mark', async () => {
  expect(await view('/embed/@owner/talk')).not.toContain(
    'data-translation-mark',
  )
})

test('F50-AC277: Given the translation mark, When the page is read, Then the mark comes first in the screen controls inside navigation, after the deck and before the title', async () => {
  const page = await view('/@owner/talk')
  const nav = DomUtils.findOne(
    (el) => el.attribs.class?.split(/\s+/).includes('viewer-nav') ?? false,
    parseDocument(page).children,
  )
  if (!nav) throw new Error('Missing viewer navigation')
  const screens = DomUtils.findOne(
    (el) => el.attribs.class?.split(/\s+/).includes('viewer-screens') ?? false,
    nav.children,
  )
  if (!screens) throw new Error('Missing screen controls')
  expect(
    DomUtils.getInnerHTML(screens).replace(/<!--[\s\S]*?-->/g, ''),
  ).toMatch(/^\s*<div\b[^>]*data-translation-mark\b/)
  const part = page.indexOf('data-translation-mark')
  expect(part).toBeGreaterThan(page.indexOf('id="deck"'))
  expect(part).toBeLessThan(page.indexOf('<h1'))
  expect(page.slice(page.indexOf('data-viewer-page-nav'), part)).toContain(
    'ViewerPageNav_viewer',
  )
})

function translationSwitch(page: string) {
  const button = DomUtils.findOne(
    (el) => el.name === 'button',
    translationPart(page).children,
  )
  if (!button) throw new Error('Missing translation switch')
  return button
}

test('F50-AC279: Given Japanese slides and an English reader, When the page is served, Then the idle mark reserves its place from the first render', async () => {
  const page = await view('/@owner/nihongo?lang=en')
  expect(translationPart(page).attribs).toHaveProperty('data-idle')
  expect(translationSwitch(page).attribs).not.toHaveProperty('hidden')
  expect(translationSwitch(page).attribs).toHaveProperty('disabled')
})

test('F50-AC279: Given slides with an English title and an English reader, When the page is served, Then no translation is expected and the switch is hidden', async () => {
  const page = await view('/@owner/talk?lang=en')
  expect(translationSwitch(page).attribs).toHaveProperty('hidden')
})

test('F50-AC279: Given Japanese slides and a reader in Japanese, When the page is served, Then the switch is hidden', async () => {
  const page = await view('/@owner/nihongo?lang=ja')
  expect(translationSwitch(page).attribs).toHaveProperty('hidden')
})

test('F50-AC29: Given an author who opted out, When a reader opens a public slide, Then the viewer has no translation mark', async () => {
  await setTranslationAllowed(db, OWNER_ID, false, 1)
  try {
    expect(await view('/@owner/talk?lang=en')).not.toContain(
      'data-translation-mark',
    )
  } finally {
    await setTranslationAllowed(db, OWNER_ID, true, 2)
  }
})

const deckFrame = (page: string) =>
  page.match(/<iframe[^>]*id="deck"[^>]*>/)?.[0]

test('F50-AC33: Given Japanese slides and translation switched on, When a reader opens them in English, Then the frame of the slides is marked to stay dark until a translation shows', async () => {
  expect(deckFrame(await view('/@owner/nihongo?lang=en'))).toContain(
    'data-translation-hold',
  )
})

test.each([
  ['a reader in Japanese', '/@owner/nihongo?lang=ja', env],
  ['an English title', '/@owner/talk?lang=en', env],
  [
    'translation switched off',
    '/@owner/nihongo?lang=en',
    { ...env, TRANSLATION_LIMITS: undefined } as unknown as Env,
  ],
])(
  'F50-AC33: Given %s, When the slides are opened, Then the frame is not marked',
  async (_name, path, environment) => {
    expect(deckFrame(await view(path, environment))).not.toContain(
      'data-translation-hold',
    )
  },
)

test('F50-AC33: Given Japanese slides in English, When the author opens them while they are not public, Then the frame is not marked', async () => {
  expect(
    deckFrame(await view('/@owner/draft?lang=en', env, owner)),
  ).not.toContain('data-translation-hold')
})
