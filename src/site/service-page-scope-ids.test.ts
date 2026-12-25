import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
import { signIn, TEST_ORIGIN, testEnv } from '../publication/test-support'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)
let alice: string
let carol: string

beforeAll(() => applyMigrations(platform.env.DB))
beforeAll(async () => {
  alice = await signIn(env, 'alice')
  carol = await signIn(env, 'carol', {
    id: 'carol-id-0000000000000000000000000',
    welcomed: false,
  })
})
afterAll(() => platform.dispose())

async function getPage(path: string, cookie: string) {
  const response = await server.fetch(
    new Request(`${TEST_ORIGIN}${path}`, { headers: { Cookie: cookie } }),
    env,
  )
  return response.text()
}

function scopeIds(html: string) {
  return Array.from(html.matchAll(/\sbf-s="([^"]*)"/g), (match) => match[1])
}

test.each([
  ['/settings', () => alice],
  ['/welcome', () => carol],
] as const)(
  'Given the page %s built by servicePage, When it is rendered twice, Then the scope ids are the same and none of them is random',
  async (path, getCookie) => {
    const cookie = getCookie()
    const first = await getPage(path, cookie)
    const second = await getPage(path, cookie)
    expect(second).toBe(first)

    const ids = scopeIds(first)
    expect(ids.length).toBeGreaterThan(0)
    for (const id of ids) {
      expect(id).toMatch(/^[A-Z][A-Za-z]*_[a-z0-9_-]+(\.[A-Za-z0-9_.:-]+)?$/)
    }
    if (path === '/settings') {
      // A client child adds a scope id with a slot suffix.
      expect(
        ids.filter((id) => /^CopyField_[a-z0-9-]+$/.test(id)),
      ).toHaveLength(1)
      expect(
        ids.filter((id) => /^ProfilePictureField_[a-z0-9-]+$/.test(id)),
      ).toHaveLength(1)
      expect(ids).not.toContain('CopyField_mcp')
      expect(ids).not.toContain('ProfilePictureField_settings')
      expect(ids).toContainEqual(
        expect.stringMatching(/^NotificationPreference_/),
      )
      expect(ids).toContain('AccountMenu_header')
    } else {
      expect(ids).toContainEqual(expect.stringMatching(/^SignupConsent_/))
    }
  },
)
