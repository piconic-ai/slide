import { DomUtils, parseDocument } from 'htmlparser2'
import { afterAll, beforeAll, expect, test } from 'vitest'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
import {
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'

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
