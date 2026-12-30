import { afterAll, beforeAll, expect, test } from 'vitest'
import server from '../app/routes'
import { seedCommunity, seedTalkLink } from '../communities/test-communities'
import { applyMigrations } from '../db/test-migrations'
import {
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'
import { saveLinkedTranslation } from '../translations/deck-link-store'
import { pageKeyOf } from '../translations/page-key'
import { TRANSLATION_VERSION } from '../translations/prompt'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const env = {
  ...testEnv(platform.env),
  // Without the origin of the slides no list has a cover.
  CONTENT_ORIGIN: 'https://content.example',
  TRANSLATION_LIMITS: {
    uncheckedSentencesAccepted: true,
    monthlyBudgetUnits: 100,
    authorMonthlyBudgetUnits: 10,
    unitsPerMillionChars: 100,
    authorWindowSeconds: 60,
    authorPagesPerWindow: 10,
    maxSentences: 10,
    maxSentenceChars: 100,
    maxTotalChars: 1000,
  },
} as unknown as Env

let owner: string
/** The public version of the first slides. */
let first: string
beforeAll(async () => {
  await applyMigrations(db)
  owner = await signIn(env)
  await seedCommunity(db, {
    id: 1,
    handle: 'meetup',
    links: ['https://meetup.connpass.com/'],
  })
  // Two of one event on a poster, and one on none.
  for (const [n, title] of ['話し方', '聞き方', '書き方'].entries()) {
    const deckId = `talk-${n}`
    const version = await seedPublic(db, deckId, 100 - n, title)
    if (n === 0) first = version
    const key = await pageKeyOf({
      sentences: [title],
      target: 'en',
      version: TRANSLATION_VERSION,
    })
    const translation = { kind: 'translated', texts: [`Way ${n}`] } as const
    await saveLinkedTranslation(db, { deckId, key, translation, now: 1 })
    if (n < 2)
      await seedTalkLink(db, {
        deckId,
        url: 'https://meetup.connpass.com/event/1/',
        title: 'Meetup #1',
      })
  }
})
afterAll(() => platform.dispose())

/** For each slide that a page or an answer lists, its title and what it has as translated. */
async function listed(path: string, lang: 'ja' | 'en') {
  const response = await server.fetch(
    new Request(TEST_ORIGIN + path, {
      headers: { Cookie: `${owner}; language=${lang}` },
    }),
    env,
  )
  expect(response.status).toBe(200)
  // What a list asks for more is no choice of a language.
  expect(response.headers.get('Set-Cookie') ?? '').not.toContain('language=')
  const text = await response.text()
  if (path.startsWith('/api/public/slides'))
    return Object.fromEntries(
      (JSON.parse(text) as { name: string; translated?: string }[]).map(
        ({ name, translated }) => [name, translated],
      ),
    )
  const html = path.startsWith('/api/')
    ? (JSON.parse(text) as { html: string }).html
    : text
  const links = html.match(
    /<a\b[^>]*\bclass="(?:[^"]* )?slide(?: [^"]*)?"[^>]*>/g,
  )
  const said = (link: string, name: string) =>
    new RegExp(`\\b${name}="([^"]*)"`).exec(link)?.[1]
  return Object.fromEntries(
    (links ?? []).map((link) => [
      said(link, 'aria-label'),
      said(link, 'data-translated'),
    ]),
  )
}

const both = { 話し方: 'Way 0', 聞き方: 'Way 1' }
const all = { ...both, 書き方: 'Way 2' }
test.each([
  ['the top page', () => '/', all],
  [
    'more posters',
    () => '/api/home/posters?at=9999999999&key=-&titles=:lang',
    both,
  ],
  ['more new slides', () => '/api/public/slides?titles=:lang', all],
  ['a profile', () => '/@owner', all],
  ['the communities of a profile', () => '/@owner/communities', both],
  ['the gatherings of a community', () => '/@meetup', both],
  ['the slides of a community', () => '/@meetup/slides', both],
  ['a gathering', () => '/link/connpass.com/event/1', both],
  [
    'what stands under other slides',
    () => `/api/viewer-lists/owner/talk-0?version=${first}`,
    { 聞き方: 'Way 1' },
  ],
  ['what one has done', () => '/my/activity', all],
])(
  'F53-AC18: Given slides whose titles are kept in translation, When a reader of the other language asks for %s, Then each has its translated title along, and for a reader of their own language none has',
  async (_, path, titles) => {
    expect(await listed(path().replace(':lang', 'en'), 'en')).toStrictEqual(
      titles,
    )
    const own = Object.keys(titles).map((title) => [title, undefined])
    expect(await listed(path().replace(':lang', 'ja'), 'ja')).toStrictEqual(
      Object.fromEntries(own),
    )
  },
)

test.each([
  '/api/public/slides',
  '/api/public/slides?titles=fr',
  '/api/home/posters?at=9999999999&key=-&titles=',
])(
  'F53-AC18: Given %s, which names no language that titles are kept in, When it is asked for, Then the slides come in the words of their authors alone',
  async (path) => {
    const slides = await listed(path, 'en')
    expect(Object.keys(slides)).toEqual(expect.arrayContaining(['話し方']))
    expect(Object.values(slides).filter(Boolean)).toEqual([])
  },
)
