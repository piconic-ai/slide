import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
import { japaneseOutside } from '../site/test-japanese'
import {
  resetTables,
  seedDeck,
  seedDeployment,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env

beforeAll(() => applyMigrations(db))
beforeEach(async () => {
  await resetTables(db)
  await seedDeck(db, 'talk')
})
afterAll(() => platform.dispose())

const english = { 'Accept-Language': 'en' }

test('Given the upload receipt page in English, When opened, Then the page and its script messages are English', async () => {
  const response = await server.fetch(
    new Request(`${TEST_ORIGIN}/uploads/x`, { headers: english }),
    env,
  )
  const page = await response.text()
  expect(page).toContain('<html lang="en">')
  expect(page).toContain('<title>Upload receipt - slide.community</title>')
  expect(japaneseOutside(page)).toEqual([])
  expect(page).toContain('Load the private receipt JSON')
  expect(page).toMatch(/bf-s="UploadReceipt_/)
  expect(page).toContain('data-service-stylesheet')
})

test('Given the upload receipt page in Japanese, When opened, Then it shows the Japanese prompt and requested deployment', async () => {
  const page = await (
    await server.fetch(new Request(`${TEST_ORIGIN}/uploads/x`), env)
  ).text()
  expect(page).toContain('<title>アップロード受領票 - slide.community</title>')
  expect(page).toContain('非公開の受領票 JSON を読み込む')
  expect(page).toMatch(/id="deployment"[^>]*value="x"/)
})

test.each([
  ['POST', '/_preview/launch?lang=en', {}, 403],
  ['POST', '/_preview/launch', english, 403],
] as const)(
  'Given %s %s on a deployment origin without a usable session, When answered, Then the reopen notice is English',
  async (method, path, headers, status) => {
    const id = await seedDeployment(db, 'talk')
    const response = await server.fetch(
      new Request(`https://d-${id}.content.example${path}`, {
        method,
        headers: {
          ...headers,
          ...(method === 'POST'
            ? {
                'Content-Type': 'application/x-www-form-urlencoded',
                'Sec-Fetch-Dest': 'iframe',
              }
            : {}),
        },
        body: method === 'POST' ? 'token=x' : undefined,
      }),
      env,
    )
    expect(response.status).toBe(status)
    const page = await response.text()
    expect(page).toContain('<html lang="en">')
    expect(page).toContain('your slides')
    expect(japaneseOutside(page)).toEqual([])
  },
)

test.each([
  ['/?lang=en', {}],
  ['/', english],
] as const)(
  'Given an unknown author-only session, When %s is opened with %j, Then the reopen notice is English',
  async (path, headers) => {
    const id = await seedDeployment(db, 'talk')
    const response = await server.fetch(
      new Request(`https://d-${id}.content.example${path}`, {
        headers: {
          ...headers,
          Cookie: `__Host-slide_preview=${'a'.repeat(43)}`,
        },
      }),
      env,
    )
    expect(response.status).toBe(401)
    const page = await response.text()
    expect(page).toContain('<html lang="en">')
    expect(japaneseOutside(page)).toEqual([])
  },
)

test('Given no language on a deployment origin, When the reopen notice is shown, Then it is Japanese', async () => {
  const id = await seedDeployment(db, 'talk')
  const page = await (
    await server.fetch(
      new Request(`https://d-${id}.content.example/_preview/launch`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Sec-Fetch-Dest': 'iframe',
        },
        body: 'token=x',
      }),
      env,
    )
  ).text()
  expect(page).toContain('<html lang="ja">')
  expect(page).toContain('スライドの管理')
})
