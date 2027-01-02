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
const env = testEnv(platform.env)
const limits = {
  uncheckedSentencesAccepted: true,
  monthlyBudgetUnits: 1000,
  authorMonthlyBudgetUnits: 1000,
  unitsPerMillionChars: 100,
  authorWindowSeconds: 3600,
  authorPagesPerWindow: 100,
  maxSentences: 50,
  maxSentenceChars: 200,
  maxTotalChars: 2000,
}
let cover: string
beforeAll(async () => {
  await applyMigrations(env.DB)
  await signIn(env)
  cover = await seedPublic(env.DB, 'sky', 1, '空')
})
afterAll(() => platform.dispose())

function get(flag: string, path = '/', tag = '', enabled = true) {
  const headers = new Headers({ 'Accept-Language': 'en' })
  if (tag) headers.set('If-None-Match', tag)
  const bindings = { ...env }
  Object.assign(bindings, {
    CONTENT_ORIGIN: 'https://content.example',
    TRANSLATED_COVER_SHOTS: flag,
    TRANSLATION_LIMITS: enabled ? limits : {},
  })
  return server.fetch(new Request(TEST_ORIGIN + path, { headers }), bindings)
}

function checkObserver(html: string, enabled: boolean, language = 'en') {
  const markers = DomUtils.findAll(
    (node) => node.attribs['bf-s']?.startsWith('TranslatedImages_') === true,
    parseDocument(html).children,
  )
  expect(markers).toHaveLength(enabled ? 1 : 0)
  if (enabled)
    expect(JSON.parse(markers[0].attribs['bf-p'])).toMatchObject({ language })
}

test.each([
  ['on', 'en', true, true],
  ['', 'en', true, false],
  ['ON', 'en', true, false],
  ['on ', 'en', true, false],
  ['on', 'ja', true, true],
  ['on', 'en', false, false],
] as const)(
  'F50-AC295: Given flag %j, lang %s and limits %s, When home renders, Then observer presence is %s',
  async (flag, lang, valid, enabled) => {
    const response = await get(flag, '/?lang=' + lang, '', valid)
    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Security-Policy')).toContain(
      "connect-src 'self'",
    )
    const html = await response.text()
    expect(html).toContain(`<html lang="${lang}">`)
    expect(html).toContain('/TranslatedImages.tsx-')
    checkObserver(html, enabled, lang)
  },
)

test('F50-AC300: Given a cover that is not kept in any other language, When the top page and more slides are read, Then only its own is named, and nothing says that there may be another', async () => {
  for (const path of ['/?lang=en', '/api/public/slides?titles=en']) {
    const response = await get('on', path)
    expect(response.status).toBe(200)
    const body = await response.text()
    expect(body).toContain(cover)
    expect(body).not.toMatch(
      /\/covers\/(small\/\d+\/)?(ja|en)\/|data-english-|englishCover|data-translated-|translatedCover/,
    )
  }
})

test.each(['', 'on'])(
  'F50-AC295: Given an anonymous English home with flag %j, When the flag changes, Then the old tag returns 200 and the new tag returns 304',
  async (flag) => {
    const before = await get(flag)
    const old = before.headers.get('ETag') ?? ''
    expect(old).not.toBe('')
    checkObserver(await before.text(), flag === 'on')
    const next = flag ? '' : 'on'
    const changed = await get(next, '/', old)
    expect(changed.status).toBe(200)
    checkObserver(await changed.text(), next === 'on')
    const tag = changed.headers.get('ETag') ?? ''
    expect(tag).not.toBe('')
    expect(tag).not.toBe(old)
    expect((await get(next, '/', tag)).status).toBe(304)
  },
)
