import { DomUtils, parseDocument } from 'htmlparser2'
import { afterAll, beforeAll, expect, test } from 'vitest'
import server from '../../app/routes'
import { applyMigrations } from '../../db/test-migrations'
import { signIn, TEST_ORIGIN, testEnv } from '../../publication/test-support'
import {
  SETTINGS_PARTS,
  SETTINGS_PATHS,
  settingsName,
} from '../../site/settings-list'
import { getPlatformProxy } from '../../test-platform'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env) as unknown as Env
let cookie = ''

beforeAll(async () => {
  await applyMigrations(platform.env.DB)
  cookie = await signIn(env, 'alice')
})
afterAll(() => platform.dispose())

type Element = ReturnType<typeof DomUtils.findAll>[number]

/** The page as its reader gets it: `find` looks in its `<main>`. */
const open = async (path: string, lang: 'ja' | 'en', who = cookie) => {
  const response = await server.fetch(
    new Request(new URL(path, TEST_ORIGIN), {
      headers: { 'Accept-Language': lang, ...(who ? { Cookie: who } : {}) },
    }),
    env,
  )
  const page = parseDocument(await response.text())
  const [main] = DomUtils.getElementsByTagName('main', page.children)
  return {
    status: response.status,
    find: (test: (element: Element) => boolean) =>
      DomUtils.findAll(test, main!.children),
    title: DomUtils.textContent(
      DomUtils.getElementsByTagName('title', page.children),
    ),
  }
}

const words = (elements: Element[]) =>
  elements.map((element) => DomUtils.textContent(element).trim())
const hasClass = (name: string) => (element: Element) =>
  (element.attribs.class ?? '').split(' ').includes(name)

/** The frames of each page, by their `id`: one part of the settings alone. */
const FRAMES = {
  profile: ['profile'],
  notifications: ['notifications'],
  language: ['language', 'translation'],
  blocks: ['blocks', 'mutes'],
  agents: ['agents'],
  export: ['export'],
  account: ['account', 'leave'],
} as const satisfies Record<keyof typeof SETTINGS_PATHS, readonly string[]>

/** What the list says, in its order. */
const NAMES = {
  ja: [
    'プロフィール',
    'お知らせ',
    '言語と翻訳',
    'ブロックとミュート',
    'AI エージェント',
    'データを書き出す',
    'アカウント',
  ],
  en: [
    'Profile',
    'Notifications',
    'Language and translation',
    'Blocking and muting',
    'AI agents',
    'Export your data',
    'Account',
  ],
}

const frames = (page: Awaited<ReturnType<typeof open>>) =>
  page
    .find((element) => element.name === 'section' && hasClass('panel')(element))
    .map((element) => element.attribs.id)

test.each(SETTINGS_PARTS)(
  'F03-AC253: Given an author, When the page %s of the settings is opened in each language, Then the list of all seven marks it alone, and only its own frames are on the page',
  async (part) => {
    for (const lang of ['ja', 'en'] as const) {
      const page = await open(SETTINGS_PATHS[part], lang)
      expect(page.status).toBe(200)

      const links = page
        .find(hasClass('settings-list'))
        .flatMap((nav) => DomUtils.getElementsByTagName('a', nav.children))
      expect(links.map((link) => link.attribs.href)).toEqual(
        Object.values(SETTINGS_PATHS),
      )
      expect(words(links)).toEqual(NAMES[lang])
      expect(
        links
          .filter((link) => link.attribs['aria-current'] === 'page')
          .map((link) => link.attribs.href),
      ).toEqual([SETTINGS_PATHS[part]])

      const name = settingsName(part, lang)
      expect(words(page.find((element) => element.name === 'h1'))).toEqual([
        name,
      ])
      expect(page.title).toContain(name)
      expect(frames(page)).toEqual(FRAMES[part])
    }
  },
)

test('F03-AC254: Given an author, When the settings’ own address is opened, Then the list stands under the heading with the profile after it, and none of the names is marked as the open page', async () => {
  const page = await open('/settings', 'ja')

  expect(words(page.find((element) => element.name === 'h1'))).toEqual(['設定'])
  expect(frames(page)).toEqual(['profile'])
  expect(page.find((element) => 'aria-current' in element.attribs)).toEqual([])
  // Which one stands beside the list, for who does not see it is marked.
  const [profile] = page.find(
    (element) => element.attribs.href === SETTINGS_PATHS.profile,
  )
  expect(DomUtils.textContent(profile!)).toBe('プロフィール(表示中)')
})

test.each([
  ['/settings', 'settings'],
  ...Object.values(SETTINGS_PATHS).map((path): [string, string] => [
    path,
    path,
  ]),
])(
  'F03-AC255: Given a visitor who is not signed in, When they open %s, Then they are asked to sign in, which leads back to it',
  async (path, to) => {
    const page = await open(path, 'ja', '')

    expect(page.status).toBe(401)
    expect(frames(page)).toEqual([])
    const [link] = page.find(hasClass('button-primary'))
    expect(link!.attribs.href).toBe(`/login?to=${encodeURIComponent(to)}`)
  },
)
