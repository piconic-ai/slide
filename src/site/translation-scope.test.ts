import { afterAll, beforeAll, expect, test } from 'vitest'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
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
  'F50-AC120, F50-AC121: Given a signed-in author, When they open settings in $lang, Then the description lists the scope and explains that stopping translation prevents new and saved translations from appearing',
  async ({ lang, scope, effect }) => {
    const response = await server.fetch(
      new Request(new URL(`/settings?lang=${lang}`, TEST_ORIGIN), {
        headers: { Cookie: cookie },
      }),
      env,
    )
    expect(response.status).toBe(200)
    const section =
      /<section\b[^>]*id="translation"[^>]*>([\s\S]*?)<\/section>/.exec(
        await response.text(),
      )?.[1]
    const description = /<p>(.*?)<\/p>/.exec(section ?? '')?.[1]
    for (const phrase of [...scope, effect]) {
      expect(description).toContain(phrase)
    }
  },
)
