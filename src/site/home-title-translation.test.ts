import { drizzle } from 'drizzle-orm/d1'
import { DomUtils, parseDocument } from 'htmlparser2'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import server from '../app/routes'
import { counting, permissionLookups } from '../cost/test-counting'
import { accounts, externalSlides } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { noticeCache } from '../maintenance/notice-middleware'
import {
  resetTables,
  seedDeck,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'
import { setTranslationAllowed } from '../translations/author-setting-store'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const orm = drizzle(db)
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env

const BOB = '2'
const CAROL = '3'
let alice = ''

beforeAll(() => applyMigrations(db))
beforeEach(async () => {
  await resetTables(db)
  alice = await signIn(env)
  await orm.insert(accounts).values([
    { user_id: BOB, handle: 'bob', created_at: 10 },
    { user_id: CAROL, handle: 'carol', created_at: 20 },
  ])
})
afterAll(() => platform.dispose())

describe('the titles of the new slides', () => {
  const limits = {
    uncheckedSentencesAccepted: true,
    monthlyBudgetUnits: 100,
    authorMonthlyBudgetUnits: 100,
    unitsPerMillionChars: 1,
    authorWindowSeconds: 60,
    authorPagesPerWindow: 10,
    maxSentences: 10,
    maxSentenceChars: 12,
    maxTotalChars: 100,
  }

  async function read(
    path: string,
    language: string,
    enabled = true,
    signedIn = false,
  ) {
    noticeCache.forget()
    const counted = counting({
      ...env,
      TRANSLATION_LIMITS: enabled ? limits : {},
    })
    try {
      const headers = new Headers({ 'Accept-Language': language })
      if (signedIn) headers.set('Cookie', alice)
      const response = await server.fetch(
        new Request(TEST_ORIGIN + path, { headers }),
        counted.env,
      )
      expect(response.status).toBe(200)
      const body = await response.text()
      const lookups = permissionLookups(counted.log)
      return {
        body,
        headers: response.headers,
        lookups,
        queries: counted.usage.d1Queries,
      }
    } finally {
      counted.restore()
    }
  }

  test('F50-AC151 F50-AC292: Given English titles, an opted-out author and an external slide, When the home opens in Japanese, Then one lookup marks only the allowed original cover and preserves its label', async () => {
    await seedPublic(db, 'sky', 30, 'Sky & sea')
    await seedPublic(db, 'lake', 20, 'Lake', BOB)
    await setTranslationAllowed(db, BOB, false, 1)
    await seedDeck(db, 'external')
    await orm.insert(externalSlides).values({
      deck_id: 'external',
      source_url: 'https://example.org/slides',
      normalized_url: 'https://example.org/slides',
      title: 'External',
      published_at: 40,
    })
    const { body, lookups } = await read('/', 'ja')
    expect(lookups).toHaveLength(1)
    expect(body).not.toContain('data-translation-hold')
    const cards = DomUtils.findAll(
      (el) => el.attribs.class === 'timeline-card-body',
      parseDocument(body).children,
    )
    expect(cards).toHaveLength(2)
    for (const [index, card] of cards.entries()) {
      const title = index === 0 ? 'Sky & sea' : 'Lake'
      const names = DomUtils.findAll(
        (el) => el.attribs.class === 'deck-cover-name',
        card.children,
      )
      expect(names.map((el) => DomUtils.textContent(el))).toEqual([title])
      const links = DomUtils.findAll(
        (el) => el.attribs.class === 'card-cover compact-slide slide',
        card.children,
      )
      expect(links.map((el) => el.attribs['aria-label'])).toEqual([title])
      const marks = Object.entries(card.attribs).filter(([name]) =>
        name.startsWith('data-translation-'),
      )
      expect(Object.fromEntries(marks)).toEqual(
        index === 0
          ? {
              'data-translation-handle': 'owner',
              'data-translation-slug': 'sky',
            }
          : {},
      )
    }
    const english = await read('/', 'en')
    expect(english.lookups).toHaveLength(0)
    expect(english.body).not.toMatch(/data-translation-(handle|slug|hold)/)
  })

  test('F50-AC152: Given mixed languages and permissions, When more slides are asked for, Then grants are language independent and only the anonymous response is shared for 60 seconds', async () => {
    await seedPublic(db, 'sky', 40, 'Sky', BOB)
    await seedPublic(db, 'lake', 30, '湖', BOB)
    await seedPublic(db, 'sea', 20, 'Sea', CAROL)
    await seedPublic(db, 'fallback', 10, null, BOB)
    await setTranslationAllowed(db, CAROL, false, 1)
    for (const signedIn of [false, true]) {
      const ja = await read('/api/public/slides', 'ja', true, signedIn)
      const en = await read('/api/public/slides', 'en', true, signedIn)
      expect(ja.lookups).toHaveLength(1)
      expect(en.lookups).toHaveLength(1)
      expect(en.body).toBe(ja.body)
      expect(JSON.parse(ja.body)).toMatchObject([
        { name: 'Sky', translationAllowed: true },
        { name: '湖', translationAllowed: true },
        { name: 'Sea', translationAllowed: false },
        { name: 'fallback', translationAllowed: false },
      ])
      expect(ja.headers.get('Cache-Control')).toBe(
        signedIn ? 'private, no-cache' : 'public, max-age=60',
      )
      expect(ja.headers.get('Vary')).not.toContain('Accept-Language')
    }
  })

  test('F50-AC152: Given missing, blank and oversized titles, When JSON is requested, Then no permission lookup runs', async () => {
    await seedPublic(db, 'fallback', 30, null)
    await seedPublic(db, 'blank', 20, '   ')
    await seedPublic(db, 'long', 10, 'x'.repeat(13))
    const { body, lookups } = await read('/api/public/slides', 'ja')
    expect(lookups).toHaveLength(0)
    expect(JSON.parse(body)).toMatchObject([
      { name: 'fallback', translationAllowed: false },
      { name: '   ', translationAllowed: false },
      { name: 'x'.repeat(13), translationAllowed: false },
    ])
  })

  test('COST-AC10 F50-AC151 F50-AC152: Given multiple candidates, When translation is enabled, Then each response adds one lookup, a page for a reader one more for the titles that are kept, and disabled responses have no marks or lookups', async () => {
    await seedPublic(db, 'sky', 20, 'Sky', BOB)
    await seedPublic(db, 'sea', 10, 'Sea', BOB)
    for (const [path, added] of [
      ['/', 2],
      ['/api/public/slides', 1],
      ['/api/public/slides?titles=ja', 2],
    ] as const) {
      const off = await read(path, 'ja', false)
      const on = await read(path, 'ja')
      expect(off.lookups).toHaveLength(0)
      expect(off.body).not.toMatch(/data-translation-|translationAllowed/)
      expect(on.lookups).toHaveLength(1)
      expect(on.queries, path).toBe(off.queries + added)
    }
  })
})
