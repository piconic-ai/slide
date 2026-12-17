import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeEach, expect, test } from 'vitest'
import server from '../app/routes'
import { pageTranslations, translationUsage } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  resetTables,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'
import { modelLines, readModelInput } from '../translations/test-model'
import { jpeg, setup } from './test-translated-cover-cache'
import { translatedImageShotKey } from './translated-image-shot'
import { takeTranslatedCoverShot } from './translated-image-shot-routes'

const platform = await getPlatformProxy<Env>()
const db = platform.env.DB
const orm = drizzle(db)
await applyMigrations(db)
beforeEach(() => resetTables(db))
afterAll(() => platform.dispose())

async function fixture(text: string) {
  const id = await seedPublic(db, 'talk', 1, 'Talk')
  const env = testEnv(platform.env)
  const ports = {
    now: Date.now,
    miss: (request: Request) => takeTranslatedCoverShot(env, request, () => {}),
    send: (request: Request, ctx: ExecutionContext) =>
      server.fetch(request, env, ctx),
  }
  const shot = await setup(id, TEST_ORIGIN, ports, text)
  const { browser, run, limit, limits, target } = shot
  Object.assign(env.BROWSER, browser)
  Object.assign(env, {
    TRANSLATED_COVER_SHOTS: 'on',
    CONTENT_ORIGIN: 'https://content.example',
  })
  env.TRANSLATION_LIMITS = limits
  env.TRANSLATED_COVER_SHOT_RATE_LIMITER = { limit }
  env.AI = new Proxy(platform.env.AI, {
    get: (obj, key) => (key === 'run' ? run : Reflect.get(obj, key)),
  })
  run.mockImplementation(async (_, { messages }) => {
    const input = readModelInput(messages)
    if (input.target !== 'ja') throw new Error('Unexpected target')
    const content =
      text === 'Body'
        ? modelLines(input.pages, 'en', () => '本文')
        : '{"page":1,"source":"other","texts":[]}'
    return { choices: [{ message: { content } }] }
  })
  const { url } = await translatedImageShotKey(target, 'ja')
  const capture = () => ports.miss(new Request(url))
  return { env, capture, run, limit, id }
}

test.each(['viewer', 'capture'])(
  'F50-AC241: Given English text, When %s translates first, Then the Japanese viewer and capture share one translation and charge',
  async (first) => {
    const { env, capture, run, limit, id } = await fixture('Body')
    await signIn(env, 'alice')
    const viewer = async () => {
      const url = TEST_ORIGIN + '/api/public/translations/alice/talk'
      const request = new Request(url, {
        method: 'POST',
        headers: { Origin: TEST_ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({ target: 'ja', texts: ['Body'] }),
      })
      const response = await server.fetch(request, env)
      expect(await response.json()).toEqual({
        translated: true,
        texts: ['本文'],
      })
    }
    if (first === 'viewer') await viewer()
    expect(await (await capture()).text()).toBe(jpeg)
    if (first === 'capture') await viewer()
    const key = `translated-cover-shots:${id}:ja`
    expect(limit).toHaveBeenCalledWith({ key })
    expect(run).toHaveBeenCalledOnce()
    expect(await orm.select().from(pageTranslations)).toMatchObject([
      { target_lang: 'ja', outcome: 'translated', texts: '["本文"]' },
    ])
    expect(await orm.$count(translationUsage)).toBe(1)
  },
)

test('F50-AC240: Given Latin text classified as other, When Japanese capture misses twice, Then one saved refusal avoids a second model call', async () => {
  const { capture, run } = await fixture('Bonjour')
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await capture()
    expect(await response.json()).toMatchObject({
      language: 'ja',
      value: { kind: 'not-needed', reason: 'other-language' },
    })
  }
  expect(run).toHaveBeenCalledOnce()
  expect(await orm.select().from(pageTranslations)).toMatchObject([
    { target_lang: 'ja', outcome: 'untranslatable', texts: null },
  ])
  expect(await orm.$count(translationUsage)).toBe(1)
})
