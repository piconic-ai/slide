import { DomUtils, parseDocument } from 'htmlparser2'
import { afterAll, beforeAll, expect, test } from 'vitest'
import server from '../app/routes'
import { smallCoverPath } from '../covers/small-cover-path'
import { applyMigrations } from '../db/test-migrations'
import {
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'
import { deckMoreQuery } from './home-more'

const platform = await getPlatformProxy<Env>()
const env = testEnv(platform.env)
let sky: string
let sea: string
beforeAll(async () => {
  await applyMigrations(env.DB)
  await signIn(env)
  sky = await seedPublic(env.DB, 'sky', 2, 'Sky')
  sea = await seedPublic(env.DB, 'sea', 1, '海')
})
afterAll(() => platform.dispose())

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

function get(lang: string, flag = 'on', tag = '', path = '/') {
  const headers = new Headers({ 'Accept-Language': lang })
  if (tag) headers.set('If-None-Match', tag)
  const bindings = { ...env }
  Object.assign(bindings, {
    CONTENT_ORIGIN: 'https://content.example',
    TRANSLATED_COVER_SHOTS: flag,
    TRANSLATION_LIMITS: limits,
  })
  return server.fetch(new Request(TEST_ORIGIN + path, { headers }), bindings)
}

test.each(['ja', 'en'])(
  'F50-AC237 F50-AC238: Given a %s home, When HTML and more cards arrive, Then only original URLs appear and the watcher targets the selected language',
  async (language) => {
    const html = await (await get(language)).text()
    const marker = DomUtils.findOne(
      (node) => node.attribs['bf-s']?.startsWith('TranslatedImages_') === true,
      parseDocument(html).children,
    )
    expect(JSON.parse(marker!.attribs['bf-p'])).toMatchObject({
      enabled: true,
      language,
    })
    for (const width of [480, 960] as const)
      expect(html).toContain(
        smallCoverPath({ kind: 'deployment', id: sky }, width),
      )
    const after = deckMoreQuery({ at: 2, handle: 'owner', slug: 'sky' }, 1)
    const path = '/api/public/slides' + after
    const cards = await (await get(language, 'on', '', path)).json()
    expect(cards).toMatchObject([{ cover: { kind: 'deployment', id: sea } }])
    for (const body of [html, JSON.stringify(cards)])
      expect(body).not.toMatch(
        /\/covers\/(small\/\d+\/)?(ja|en)\/|data-(english|translated)-/,
      )
  },
)

test('Given an anonymous home, When the language or enabled state changes, Then only the current validator returns 304', async () => {
  let tag = ''
  const states = [
    ['en', 'on'],
    ['ja', 'on'],
    ['ja', ''],
  ]
  for (const [lang, flag] of states) {
    const response = await get(lang, flag, tag)
    expect(response.status).toBe(200)
    const current = response.headers.get('ETag') ?? ''
    expect(current).not.toBe('')
    expect(current).not.toBe(tag)
    expect((await get(lang, flag, current)).status).toBe(304)
    tag = current
  }
})
