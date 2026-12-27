import { SETTINGS_PATHS } from './settings-list'
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, expect, test } from 'vitest'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
import {
  externalTransmission,
  translationRevision,
} from '../legal/texts/external-transmission'
import {
  signIn,
  TEST_ORIGIN,
  testEnv,
  withInvited,
} from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = withInvited(testEnv(platform.env))
let cookie: string

beforeAll(async () => {
  await applyMigrations(env.DB)
  cookie = await signIn(env, 'alice')
})
afterAll(() => platform.dispose())

test('F50-AC122: Given the external transmission notice, When the Cloudflare purpose is compared with the Markdown source, Then the two match', () => {
  const markdown = readFileSync(
    new URL('../legal/handed-over/external-transmission.md', import.meta.url),
    'utf8',
  )
  const row = markdown
    .split('\n')
    .find((line) => line.startsWith('| Cloudflare'))
  const purpose = externalTransmission.rows.find((row) =>
    row.destination.startsWith('Cloudflare'),
  )?.purpose
  expect(purpose).toBeDefined()
  expect(row?.split('|')[3]?.trim()).toBe(purpose)
})

test('F50-AC122: Given the expanded translation scope, When a reader opens the Japanese external transmission page, Then the dated translation revision appears last in the history', async () => {
  const response = await server.fetch(
    new Request(new URL('/privacy/external?lang=ja', TEST_ORIGIN)),
    env,
  )
  expect(response.status).toBe(200)
  const { date, summary } = translationRevision
  expect(await response.text()).toContain(`<li>${date}: ${summary}</li></ul>`)
})

test.each([
  {
    lang: 'ja',
    scope: [
      '公開スライドの各ページ',
      '題名',
      '説明',
      '公開した記事',
      '縦読み',
      '一覧',
    ],
    effect: 'すべてのスライドで新しい訳を作らず、すでにある訳も表示しません',
  },
  {
    lang: 'en',
    scope: [
      'pages',
      'titles',
      'descriptions',
      'public slides',
      'published articles',
      'vertical reading',
      'lists',
    ],
    effect: 'we won’t create or show translations for any of your slides',
  },
])(
  'F50-AC120: Given a signed-in author, When they open settings in $lang, Then the description lists the scope and explains that stopping translation prevents new and saved translations from appearing',
  async ({ lang, scope, effect }) => {
    for (const path of Object.values(SETTINGS_PATHS)) {
      const response = await server.fetch(
        new Request(new URL(`${path}?lang=${lang}`, TEST_ORIGIN), {
          headers: { Cookie: cookie },
        }),
        env,
      )
      expect(response.status).toBe(200)
      const section =
        /<section\b[^>]*id="translation"[^>]*>([\s\S]*?)<\/section>/.exec(
          await response.text(),
        )?.[1]
      if (path !== '/settings/language') {
        expect(section).toBeUndefined()
        continue
      }
      const description = /<p>(.*?)<\/p>/.exec(section ?? '')?.[1]
      for (const phrase of [...scope, effect]) {
        expect(description).toContain(phrase)
      }
    }
  },
)
