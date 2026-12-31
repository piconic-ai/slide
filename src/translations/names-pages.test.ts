import { DomUtils, parseDocument } from 'htmlparser2'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import server from '../app/routes'
import { addExternalTalk } from '../communities/external-talk-store'
import { seedCommunity, seedTalkLink } from '../communities/test-communities'
import { communities, externalSlides, translatedWords } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  OWNER_ID,
  seedDeck,
  seedDeployment,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'
import { setTranslationAllowed } from './author-setting-store'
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
/** The public version of the first slides. */
let version = ''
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
    const id = await seedPublic(db, `talk-${n}`, 100 - n, title)
    if (n === 0) version = id
    await seedTalkLink(db, {
      deckId: `talk-${n}`,
      url: 'https://meetup.connpass.com/event/1/',
      title: event[0],
    })
  }
  await addExternalTalk(db, {
    communityId: 1,
    meetingUrl: 'https://meetup.connpass.com/event/1/',
    url: 'https://slides.example/notes',
    title: 'Notes',
    presenter: '',
    playerUrl: null,
    addedBy: OWNER_ID,
    now: 600,
  })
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

/** What the author sees of an article with their slides, in English, before it is kept. */
async function articlePreview(slug: string) {
  const response = await server.fetch(
    new Request(`${TEST_ORIGIN}/my/slides/${slug}/article`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Origin: TEST_ORIGIN,
        Cookie: owner + '; language=en',
      },
      body: new URLSearchParams({ action: 'preview', body: 'Text' }),
    }),
    env,
  )
  expect(response.status).toBe(200)
  return response.text()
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
  ['the page of a slide', '/@owner/talk-0', [event]],
  [
    'what stands under slides',
    '/api/viewer-lists/owner/talk-0?version=:version',
    [community],
  ],
  ['slides of another site', '/view/slides.example/notes', [event]],
])(
  'F50-AC308: Given names that are kept in English, When a reader of English opens %s, Then it has them from the start with its own words beside, and a reader of Japanese has its own words alone',
  async (_, path, names) => {
    const at = (lang: 'ja' | 'en') =>
      page(path.replace(':lang', lang).replace(':version', version), lang)
    const english = await at('en')
    expect(turned(english)).toEqual(pairs(...names))
    // What turns them back is on every page that has them.
    if (!path.startsWith('/api/')) expect(english).toContain('TranslatedImages')
    const japanese = await at('ja')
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

test.each([
  '/',
  '/api/home/posters?at=9999999999&key=-&titles=:lang',
  '/link/connpass.com/event/1',
  '/@meetup',
  '/@owner',
  '/my/activity',
])(
  'F50-AC313, F53-AC16: Given %s, whose covers tell the event of their slides, When a reader presses one, Then it is the name that the page of the slides shows',
  async (path) => {
    for (const [n, lang] of (['ja', 'en'] as const).entries()) {
      const html = await page(path.replace(':lang', lang), lang)
      const told = [...html.matchAll(/ data-event="([^"]+)"/g)].map(
        ([, name]) => name,
      )
      expect(told.length).toBeGreaterThan(0)
      expect(new Set(told)).toEqual(new Set([event[n]]))
      const slide = await page('/@owner/talk-0', lang)
      expect(slide).toMatch(
        new RegExp(
          `class="author-event"[^>]*>.*?<span[^>]*>${event[n]}</span>`,
        ),
      )
    }
  },
)

/** Whether one of the two switches is there, and whether it can be used at once. */
function switchOf(html: string, className: string) {
  const found = DomUtils.findOne(
    ({ attribs }) => attribs.class?.split(' ').includes(className) ?? false,
    parseDocument(html).children,
  )
  if (!found) return 'none'
  const { hidden, disabled } = found.attribs
  return hidden === undefined && disabled === undefined ? 'on' : 'off'
}

test('F50-AC314: Given slides in English at an event with a Japanese name, When their page is opened, Then only a reader of English finds the mark beside them, from the start; and where their author stopped translation, that of the header, which leads back from names and covers', async () => {
  const switches = async (lang: 'ja' | 'en') => {
    const html = await page('/@owner/talk-0', lang)
    const beside = html.replace(/class="[^"]*words-switch[^"]*"/, '')
    return [
      switchOf(beside, 'translation-switch'),
      switchOf(html, 'words-switch'),
    ]
  }
  expect(await switches('en')).toEqual(['on', 'none'])
  expect(await switches('ja')).toEqual(['off', 'none'])
  await setTranslationAllowed(db, OWNER_ID, false, 1)
  try {
    expect(await switches('en')).toEqual(['none', 'on'])
    expect(turned(await page('/@owner/talk-0', 'en'))).toEqual(pairs(event))
  } finally {
    await setTranslationAllowed(db, OWNER_ID, true, 2)
  }
})

test('F50-AC313: Given slides that their author keeps on another site, and a draft, both at the event, When their author opens them in English, Then the first have its name in English, and the draft, which nobody else sees yet, its own', async () => {
  const url = 'https://slides.example/mine'
  await seedDeck(db, 'mine')
  await drizzle(db).insert(externalSlides).values({
    deck_id: 'mine',
    source_url: url,
    normalized_url: url,
    title: 'Mine',
    published_at: 1,
  })
  await seedDeck(db, 'draft')
  await seedDeployment(db, 'draft')
  for (const deckId of ['mine', 'draft'])
    await seedTalkLink(db, {
      deckId,
      url: 'https://meetup.connpass.com/event/1/',
      title: event[0],
    })
  const mine = await page('/@owner/slides.example/mine', 'en')
  expect(turned(mine)).toEqual(pairs(event))
  expect(switchOf(mine, 'words-switch')).toBe('on')
  const draft = await page('/@owner/draft', 'en')
  expect(turned(draft)).toEqual([])
  expect(draft).toContain(event[0])
  expect(switchOf(draft, 'words-switch')).toBe('none')
  // What an author has written for the first, before it is published with them.
  const preview = await articlePreview('mine')
  expect(turned(preview)).toEqual([])
  expect(preview).toContain(event[0])
  expect(switchOf(preview, 'words-switch')).toBe('none')
})
