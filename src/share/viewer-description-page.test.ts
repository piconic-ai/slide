import { inArray } from 'drizzle-orm'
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
const description = '冬の夜空を見上げる。'
let owner = ''

beforeAll(async () => {
  await applyMigrations(db)
  owner = await signIn(env)
  const published = await seedPublic(db, 'stars', 1, 'Stars')
  await seedPublic(db, 'empty', 1, '星の観察')
  await seedDeck(db, 'draft')
  const draft = await seedDeployment(db, 'draft')
  await drizzle(db)
    .update(deployments)
    .set({ description })
    .where(inArray(deployments.id, [published, draft]))
})
afterAll(() => platform.dispose())

async function paragraph(path: string, environment = env, cookie = '') {
  const response = await server.fetch(
    new Request(TEST_ORIGIN + '/@owner/' + path, {
      headers: { Cookie: cookie },
    }),
    environment,
  )
  expect(response.status).toBe(200)
  return DomUtils.findOne(
    (element) => element.attribs.class === 'viewer-description',
    parseDocument(await response.text()).children,
  )
}

/** Whether the page asks for a translation of it. It shows its own words either way. */
async function asks(path: string, environment = env, cookie = '') {
  const element = await paragraph(path, environment, cookie)
  if (!element) throw new Error('Missing description')
  expect(DomUtils.textContent(element)).toBe(description)
  expect(element.attribs).not.toHaveProperty('data-translation-hold')
  return 'data-translatable' in element.attribs
}

test('F50-AC102 F50-AC121: Given an author who opted out, When an English reader opens the slides, Then no translation of the Japanese description is asked for', async () => {
  await setTranslationAllowed(db, OWNER_ID, false, 1)
  try {
    expect(await asks('stars?lang=en')).toBe(false)
  } finally {
    await setTranslationAllowed(db, OWNER_ID, true, 2)
  }
})

test('F50-AC102: Given a draft, When its author opens it in English, Then no translation of the Japanese description is asked for', async () => {
  expect(await asks('draft?lang=en', env, owner)).toBe(false)
})

test('F50-AC102: Given no translation settings, When an English reader opens the slides, Then no translation of the Japanese description is asked for', async () => {
  const disabled = { ...env, TRANSLATION_LIMITS: undefined }
  expect(await asks('stars?lang=en', disabled as unknown as Env)).toBe(false)
})

test('F50-AC101 F50-AC103: Given a Japanese description, When a Japanese reader opens the slides, Then no translation of the description is asked for', async () => {
  expect(await asks('stars?lang=ja')).toBe(false)
})

test('F50-AC101: Given an empty description, When an English reader opens the slides, Then there is no description to translate', async () => {
  expect(await paragraph('empty?lang=en')).toBeNull()
})

test('F50-AC100 F50-AC289: Given a Japanese description and an English title, When an English reader opens the slides, Then it is there in its own words and a translation is asked for', async () => {
  expect(await asks('stars?lang=en')).toBe(true)
})
