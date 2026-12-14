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
    (element) => 'data-viewer-translation' in element.attribs,
    parseDocument(page).children,
  )
  if (!part) throw new Error('Missing translation part')
  return part
}

test("F50-AC37: Given public slides and translation switched on, When a reader opens them in English, Then the page holds the translation part with the endpoint of the slides, the reader's language and the caps, and its texts are in English", async () => {
  const page = await view('/@owner/talk?lang=en')
  const part = translationPart(page)
  expect(JSON.parse(part.attribs['bf-p'])).toMatchObject({
    endpoint: '/api/public/translations/owner/talk',
    target: 'en',
    ...caps,
  })
  const text = DomUtils.textContent(part)
  expect(text).toContain('Auto-translated from Japanese')
  expect(text).toContain('Show original')
  expect(japaneseOutside(page).join(' ')).not.toMatch(
    /英語から自動翻訳|原文を表示/,
  )
})

test('F50-AC37: Given the same slides, When a reader opens them in Japanese, Then the texts are 英語から自動翻訳 and 原文を表示', async () => {
  const part = translationPart(await view('/@owner/talk?lang=ja'))
  expect(JSON.parse(part.attribs['bf-p'])).toMatchObject({ target: 'ja' })
  const text = DomUtils.textContent(part)
  expect(text).toContain('英語から自動翻訳')
  expect(text).toContain('原文を表示')
})

test('Given no TRANSLATION_LIMITS, When a reader opens public slides, Then the page holds no translation part', async () => {
  const page = await view('/@owner/talk', {
    ...env,
    TRANSLATION_LIMITS: undefined,
  })
  expect(page).not.toContain('data-viewer-translation')
})

test('Given the author opens their own slides that are not public, When the viewer is shown, Then the page holds no translation part', async () => {
  const page = await view('/@owner/draft', env, owner)
  expect(page).toContain('data-owner-launch')
  expect(page).not.toContain('data-viewer-translation')
})

test('F50-AC21: Given public slides and translation switched on, When their embed page is opened, Then it holds no translation part', async () => {
  expect(await view('/embed/@owner/talk')).not.toContain(
    'data-viewer-translation',
  )
})

test('F50-AC37: Given the translation part, When the page is read, Then it sits in the navigation row under the seek bar, after the frame of the slides and before the title', async () => {
  const page = await view('/@owner/talk')
  const nav = page.indexOf('data-viewer-page-nav')
  const part = page.indexOf('data-viewer-translation')
  expect(nav).toBeGreaterThanOrEqual(0)
  expect(part).toBeGreaterThan(nav)
  expect(part).toBeGreaterThan(page.indexOf('id="deck"'))
  expect(part).toBeLessThan(page.indexOf('<h1'))
  expect(page.slice(nav, part)).toContain('ViewerPageNav_viewer')
})

const partMarkup = (page: string) =>
  page.match(/<div\b[^>]*data-viewer-translation=""[^>]*>/)?.[0] ?? ''
const noticeMarkup = (page: string) =>
  page
    .slice(page.indexOf('data-viewer-translation'))
    .match(/<div\b[^>]*class="viewer-notice"[^>]*>/)?.[0] ?? ''

test('F50-AC39: Given Japanese slides and an English reader, When the page is served, Then the line is kept blank from the first render, so that nothing moves when it speaks', async () => {
  const page = await view('/@owner/nihongo?lang=en')
  expect(partMarkup(page)).not.toMatch(/\bhidden\b/)
  expect(noticeMarkup(page)).toMatch(/\bdata-idle=""/)
  expect(noticeMarkup(page)).toMatch(/\baria-hidden="true"/)
})

test('F50-AC39: Given slides with an English title and an English reader, When the page is served, Then no translation is expected and the line is collapsed', async () => {
  const page = await view('/@owner/talk?lang=en')
  expect(partMarkup(page)).toMatch(/\bhidden=""/)
})

test('F50-AC39: Given Japanese slides and a reader in Japanese, When the page is served, Then the line is collapsed', async () => {
  const page = await view('/@owner/nihongo?lang=ja')
  expect(partMarkup(page)).toMatch(/\bhidden=""/)
})

test('F50-AC29: Given an author who opted out, When a reader opens a public slide, Then the viewer has no translation part', async () => {
  await setTranslationAllowed(db, OWNER_ID, false, 1)
  try {
    expect(await view('/@owner/talk?lang=en')).not.toContain(
      'data-viewer-translation',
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
