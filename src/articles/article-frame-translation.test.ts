import { afterAll, beforeAll, expect, test } from 'vitest'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
import {
  OWNER_ID,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'
import { setTranslationAllowed } from '../translations/author-setting-store'
import { keepArticle } from './store'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)
const db = env.DB
const viewer = TEST_ORIGIN + '/@owner/talk'
const limits = {
  uncheckedSentencesAccepted: true,
  monthlyBudgetUnits: 100,
  authorMonthlyBudgetUnits: 100,
  unitsPerMillionChars: 1,
  authorWindowSeconds: 60,
  authorPagesPerWindow: 10,
  maxSentences: 5,
  maxSentenceChars: 80,
  maxTotalChars: 200,
}
const enabled = Object.assign({ ...env }, { TRANSLATION_LIMITS: limits })

beforeAll(async () => {
  await applyMigrations(db)
  await signIn(env)
  await seedPublic(db, 'talk', 1, '星空')
  await keepArticle(db, {
    deckId: 'talk',
    body: viewer + '/3',
    status: 'published',
    citations: [],
    now: 5,
  })
})
afterAll(() => platform.dispose())

async function publicArticle(environment: Env) {
  const response = await server.fetch(
    new Request(viewer + '?lang=en'),
    environment,
  )
  expect(response.status).toBe(200)
  const html = await response.text()
  expect(html).toMatch(
    /<div data-article-frame="[^"]+" data-article-frame-page="3">/,
  )
  expect(html).toContain('bf-s="ArticlePageFrames_article"')
  return html
}

test('F50-AC214: Given translation is enabled, When a reader opens the article, Then the viewer includes both the page frame and translation controls', async () => {
  const html = await publicArticle(enabled)
  expect(html).toContain('bf-s="ViewerTranslation_viewer"')
  expect(html).toContain('data-viewer-translation')
})

test('F50-AC214: Given the service has no translation limits configured, When a reader opens the article, Then the page frame remains without translation controls', async () => {
  expect(await publicArticle(env)).not.toMatch(
    /ViewerTranslation_viewer|data-viewer-translation/,
  )
})

test('F50-AC214: Given the author opted out, When a reader opens the article, Then the page frame remains without translation controls', async () => {
  await setTranslationAllowed(db, OWNER_ID, false, 1)
  try {
    expect(await publicArticle(enabled)).not.toMatch(
      /ViewerTranslation_viewer|data-viewer-translation/,
    )
  } finally {
    await setTranslationAllowed(db, OWNER_ID, true, 2)
  }
})
