import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
import {
  OWNER_ID,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { seedCommunity } from './test-communities'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)
let cookie = ''

beforeAll(async () => {
  await applyMigrations(env.DB)
  cookie = await signIn(env)
  await seedCommunity(env.DB, {
    id: 41,
    handle: 'kanagawapm',
    name: 'Kanagawa.pm',
    links: ['https://kanagawapm.connpass.com/'],
    creator: OWNER_ID,
  })
})
afterAll(() => platform.dispose())

test.each([
  ['/communities/new', 'ja', 'GitHub のリポジトリ'],
  ['/communities/new', 'en', 'GitHub repository'],
  ['/@kanagawapm/edit', 'ja', 'GitHub のリポジトリ'],
  ['/@kanagawapm/edit', 'en', 'GitHub repository'],
])(
  'F30-AC106: Given %s in %s, When it is read, Then what is said of the links shows GitHub’s form https://github.com/<owner>/<repo>',
  async (path, lang, label) => {
    const response = await server.fetch(
      new Request(`${TEST_ORIGIN}${path}?lang=${lang}`, {
        headers: { Cookie: cookie },
      }),
      env,
    )
    expect(response.status).toBe(200)
    expect(await response.text()).toContain(
      `<dt>${label}</dt><dd><code>https://github.com/&lt;owner&gt;/&lt;repo&gt;</code></dd>`,
    )
  },
)
