import { DomUtils, parseDocument } from 'htmlparser2'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import server from '../app/routes'
import { seedCommunity, seedTalkLink } from '../communities/test-communities'
import { communities, translatedWords } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'
import { NAMES_VERSION } from './name-prompt'
import { TRANSLATION_VERSION } from './prompt'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const run = vi.fn(async () => {
  throw new Error('No model is asked where everything is kept')
})
const env = {
  ...testEnv(platform.env),
  AI: { run },
  CONTENT_ORIGIN: 'https://content.example',
  TRANSLATED_COVER_SHOTS: 'on',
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

const community = ['しもきた LT ナイト', 'Shimokita LT Night'] as const
const event = ['しもきた LT ナイト #12', 'Shimokita LT Night #12'] as const
const about = ['スライドを作る人の集まり', 'People who make slides'] as const

let owner = ''
beforeAll(async () => {
  await applyMigrations(db)
  owner = await signIn(env)
  const orm = drizzle(db)
  await seedCommunity(db, {
    id: 1,
    handle: 'meetup',
    links: ['https://meetup.connpass.com/'],
  })
  await orm
    .update(communities)
    .set({ name: community[0], description: about[0] })
  for (const [n, title] of ['One', 'Two'].entries()) {
    await seedPublic(db, `talk-${n}`, 100 - n, title)
    await seedTalkLink(db, {
      deckId: `talk-${n}`,
      url: 'https://meetup.connpass.com/event/1/',
      title: event[0],
    })
  }
  const kept = ([words, translated]: readonly [string, string]) => ({
    words,
    translated,
    target_lang: 'en',
    asked_at: 1,
  })
  await orm.insert(translatedWords).values([
    { ...kept(community), kind: 'name', version: NAMES_VERSION },
    { ...kept(event), kind: 'name', version: NAMES_VERSION },
    { ...kept(about), kind: 'text', version: TRANSLATION_VERSION },
  ])
})
afterAll(() => platform.dispose())

/** The page as a reader of a language has it, and what the Worker does after it. */
async function page(path: string, lang: 'ja' | 'en') {
  const work: Promise<unknown>[] = []
  const response = await server.fetch(
    new Request(TEST_ORIGIN + path, {
      // To its founder the top page does not offer a community that they follow.
      headers: {
        Cookie: `${path === '/' ? '' : owner + '; '}language=${lang}`,
      },
    }),
    env,
    {
      waitUntil: (promise: Promise<unknown>) => work.push(promise),
      passThroughOnException() {},
      props: {},
    } as unknown as ExecutionContext,
  )
  expect(response.status, path).toBe(200)
  const text = await response.text()
  await Promise.all(work)
  const html = path.startsWith('/api/')
    ? [JSON.parse(text)].map(
        ({ html, days }) => html ?? JSON.stringify(days),
      )[0]
    : text
  return html as string
}

/** What a page has in another language: how it is shown, and its own words. */
function turned(html: string) {
  const [main] = html.includes('<main')
    ? DomUtils.getElementsByTagName('main', parseDocument(html))
    : [parseDocument(html)]
  return DomUtils.findAll(
    ({ attribs }) => 'data-own-words' in attribs,
    'children' in main! ? main.children : [],
  ).map((node) => [
    DomUtils.textContent(node).trim(),
    node.attribs['data-own-words'],
  ])
}
const pairs = (...names: (readonly [string, string])[]) =>
  names.map(([own, shown]) => [shown, own])
/** The first letter of a community stands for its logo. */
const logo = ['し', 'S'] as const

test.each([
  ['the top page', '/', [event, community]],
  [
    'more posters',
    '/api/home/posters?at=9999999999&key=-&titles=:lang',
    [event],
  ],
  ['a gathering', '/link/connpass.com/event/1', [logo, community, event]],
  ['a community', '/@meetup', [logo, community, about, event]],
  ['the slides of a community', '/@meetup/slides', [logo, community, about]],
  ['who follows a community', '/@meetup/followers', [logo, community, about]],
  ['every community', '/communities', [logo, community]],
  ['a profile', '/@owner', [event, event]],
  ['the communities of a profile', '/@owner/communities', [community]],
  ['what one has done', '/my/activity', [logo, community]],
])(
  'F50-AC308: Given names that are kept in English, When a reader of English opens %s, Then it has them from the start with its own words beside, and a reader of Japanese has its own words alone',
  async (_, path, names) => {
    const english = await page(path.replace(':lang', 'en'), 'en')
    expect(turned(english)).toEqual(pairs(...names))
    // What turns them back is on every page that has them.
    if (!path.startsWith('/api/')) expect(english).toContain('TranslatedImages')
    const japanese = await page(path.replace(':lang', 'ja'), 'ja')
    expect(turned(japanese)).toEqual([])
    for (const [own, shown] of names) {
      expect(japanese).toContain(own)
      if (shown.length > 1) expect(japanese).not.toContain(shown)
    }
    expect(run).not.toHaveBeenCalled()
  },
)

test.each([
  ['/', 'Follow '],
  ['/communities', 'Follow '],
  ['/@owner/communities', 'Follow '],
  ['/@meetup', 'Unfollow '],
])(
  'F50-AC312: Given %s, which has a button to follow a community, When a reader of English hears of it, Then the button names it as the page does, with its own name beside',
  async (path, does) => {
    const [button] = DomUtils.findAll(
      ({ attribs }) => 'data-own-label' in attribs,
      parseDocument(await page(path, 'en')).children,
    )
    expect(button?.attribs).toMatchObject({
      'aria-label': does + community[1],
      'data-own-label': does + community[0],
    })
  },
)

test('F50-AC307: Given the name of a gathering that is not written, When a tab of its community that does not show it is opened, Then it is not asked for', async () => {
  const orm = drizzle(db)
  const row = eq(translatedWords.words, event[0])
  const [kept] = await orm.delete(translatedWords).where(row).returning()
  await page('/@meetup/followers', 'en')
  await page('/@meetup/slides', 'en')
  expect(await orm.$count(translatedWords, row)).toBe(0)
  await orm.insert(translatedWords).values(kept!)
})
