import { DomUtils, parseDocument } from 'htmlparser2'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import {
  accounts,
  decks,
  deployments,
  externalSlides,
  profiles,
} from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  OWNER_ID,
  resetTables,
  seedDeck,
  seedDeployment,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { seedTalkLink } from '../communities/test-communities'
import { coloursOf } from '../decks/slide-colours'
import { gatheringSlides } from '../links/test-gathering-page'
import type { HomeSlide } from '../site/home-slides'
import { setTranslationAllowed } from '../translations/author-setting-store'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const orm = drizzle(db)
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env
const OTHER_ID = '9'

let owner = ''
beforeAll(() => applyMigrations(db))
beforeEach(async () => {
  await resetTables(db)
  // Signing in records the handle "owner".
  owner = await signIn(env)
  await orm.insert(accounts).values([
    { user_id: OTHER_ID, handle: 'other', created_at: 1 },
    { user_id: '10', handle: 'quiet', created_at: 1 },
  ])
})
afterAll(() => platform.dispose())

const view = (path: string, cookie = '') =>
  server.fetch(
    new Request(`${TEST_ORIGIN}${path}`, {
      headers: cookie ? { Cookie: cookie } : {},
    }),
    env,
  )

/** Decks that have ready deployments but no public pointer. */
async function seedHidden() {
  await seedDeck(db, 'draft')
  await seedDeployment(db, 'draft')
  await seedDeck(db, 'paused')
  const paused = await seedDeployment(db, 'paused')
  await orm
    .update(decks)
    .set({ paused_at: 1, resume_deployment_id: paused })
    .where(eq(decks.id, 'paused'))
  await seedDeck(db, 'deleted')
  await seedDeployment(db, 'deleted')
  await orm.update(decks).set({ deleted_at: 1 }).where(eq(decks.id, 'deleted'))
}

const cardLinks = (page: string) =>
  gatheringSlides(page).map(({ href }) => href)

const recentDecks = async () => {
  const response = await view('/api/public/slides')
  expect(response.status).toBe(200)
  return {
    response,
    decks: (await response.json()) as HomeSlide[],
  }
}

test('F44-AC42: Given an author who wrote their name and one who did not, When the new slides are requested, Then each comes once with its own author’s name, or their handle', async () => {
  await seedPublic(db, 'mine', 100, 'Mine')
  await seedPublic(db, 'theirs', 200, 'Theirs', OTHER_ID)
  await orm.insert(profiles).values({ user_id: OTHER_ID, name: 'Other One' })
  const { decks: listed } = await recentDecks()
  expect(listed.map(({ href, authorName }) => [href, authorName])).toEqual([
    ['/@other/theirs', 'Other One'],
    ['/@owner/mine', '@owner'],
  ])
})

test('F52-AC2: Given public slides, When the author of one chooses its colours, Then its card has them and the other keeps its own', async () => {
  await seedPublic(db, 'chosen', 200, 'Chosen')
  await seedPublic(db, 'other', 100, 'Other')
  await db
    .prepare("UPDATE decks SET colours = 'black-sesame' WHERE id = 'chosen'")
    .run()
  const { decks } = await recentDecks()
  expect(decks).toEqual([
    expect.objectContaining({ slug: 'chosen', colours: 'black-sesame' }),
    expect.objectContaining({ slug: 'other', colours: coloursOf('other') }),
  ])
})

test('Given public, draft, paused and deleted decks of two authors, When the recent decks are requested, Then only public decks come newest first with their authors', async () => {
  await seedPublic(db, 'old', 100, 'Old talk')
  await seedPublic(db, 'theirs', 150, '<b>Bold</b> & co', OTHER_ID)
  await seedPublic(db, 'new', 200, null)
  await seedHidden()
  const { response, decks } = await recentDecks()
  expect(decks).toEqual([
    {
      // An untitled deck is named by its ID.
      name: 'new',
      href: '/@owner/new',
      speaker: '@owner',
      event: null,
      author: { initial: 'O', avatarUrl: `/avatars/${OWNER_ID}?v=g` },
      handle: 'owner',
      slug: 'new',
      authorName: '@owner',
      authorHref: '/@owner',
      publishedAt: '1970-01-01T00:03:20.000Z',
      cover: { kind: 'deployment', id: expect.any(String) },
      ownCover: false,
      colours: coloursOf('new'),
      previewPages: [1, 2, 3].map((page) =>
        expect.stringMatching(new RegExp('/' + page + '\\.jpg$')),
      ),
    },
    expect.objectContaining({
      // Titles stay text; the page renders them escaped.
      name: '<b>Bold</b> & co',
      href: '/@other/theirs',
      authorHref: '/@other',
    }),
    expect.objectContaining({ name: 'Old talk', href: '/@owner/old' }),
  ])
  expect(response.headers.get('Cache-Control')).toBe('public, max-age=60')
})

test('Given more public decks than are asked for, When the recent decks are requested without a number, Then the eight most recent come', async () => {
  for (let index = 0; index < 10; index++)
    await seedPublic(db, `deck-${index}`, 100 + index, null)
  const { decks } = await recentDecks()
  expect(decks).toHaveLength(8)
  expect(decks[0]?.href).toBe('/@owner/deck-9')
})

test('Given no public decks, When the recent decks are requested, Then the list is empty', async () => {
  await seedHidden()
  expect((await recentDecks()).decks).toEqual([])
})

test('F21-AC74: Given slides of two authors, When the profile of one is opened, Then theirs that are public stand there as covers, the one last made public first', async () => {
  // It was mended after the newer one was published, and keeps its place.
  await seedPublic(db, 'old', 300, 'Old talk')
  await orm
    .update(decks)
    .set({ first_published_at: 100 })
    .where(eq(decks.id, 'old'))
  await seedPublic(db, 'theirs', 150, 'Theirs', OTHER_ID)
  const version = await seedPublic(db, 'new', 200, 'New talk')
  await seedHidden()
  const response = await view('/@owner')
  expect(response.status).toBe(200)
  const page = await response.text()
  expect(gatheringSlides(page)).toEqual([
    {
      name: 'New talk',
      href: '/@owner/new',
      colours: coloursOf('new'),
      cover: `/covers/small/480/${version}.webp`,
      by: null,
      menu: null,
    },
    expect.objectContaining({ name: 'Old talk', href: '/@owner/old' }),
  ])
  expect(response.headers.get('X-Robots-Tag')).toBeNull()
  expect(cardLinks(await (await view('/@other')).text())).toEqual([
    '/@other/theirs',
  ])
})

test('F21-AC74: Given slides linked to gatherings, When the profile is opened, Then over each stands the first one that has a name, which leads to its page, and nothing else', async () => {
  const connpass = (n: number) => `https://shimokita.connpass.com/event/${n}/`
  const article = 'https://example.com/article'
  for (const [slug, at] of [
    ['two', 5],
    ['later', 4],
    ['unnamed', 3],
    ['article', 2],
    ['alone', 1],
  ] as const)
    await seedPublic(db, slug, at, slug)
  await seedDeck(db, 'elsewhere')
  await orm.insert(externalSlides).values({
    deck_id: 'elsewhere',
    source_url: 'https://example.org/slides',
    normalized_url: 'https://example.org/slides',
    title: 'Elsewhere',
    published_at: 1,
  })
  const links: readonly (readonly [string, string, string?])[] = [
    ['two', connpass(12), 'しもきた LT ナイト #12'],
    ['two', connpass(11), 'しもきた LT ナイト #11'],
    ['later', connpass(10)],
    ['later', connpass(11)],
    ['unnamed', connpass(10)],
    ['elsewhere', connpass(12)],
  ]
  for (const [deckId, url, title] of links)
    await seedTalkLink(db, { deckId, url, title })
  await seedTalkLink(db, {
    deckId: 'article',
    url: article,
    kind: 'article',
    title: '記事',
  })
  const page = await (await view('/@owner')).text()
  const at = (n: number) => ({
    name: `しもきた LT ナイト #${n}`,
    href: `/link/connpass.com/event/${n}`,
  })
  const [, card = ''] = page.split('class="timeline-card-body"')
  expect(card.indexOf('slide-by')).toBeGreaterThan(0)
  expect(card.indexOf('slide-by')).toBeLessThan(card.indexOf('card-cover'))
  expect(gatheringSlides(page).map(({ name, by }) => [name, by])).toEqual([
    ['two', at(12)],
    ['later', at(11)],
    ['unnamed', null],
    ['article', null],
    ['alone', null],
    ['Elsewhere', at(12)],
  ])
  const list = DomUtils.findOne(
    ({ attribs }) => attribs.class === 'slide-list',
    parseDocument(page).children,
  )!
  expect(DomUtils.getElementsByTagName('time', list)).toEqual([])
})

const limits = {
  uncheckedSentencesAccepted: true,
  monthlyBudgetUnits: 100,
  authorMonthlyBudgetUnits: 100,
  unitsPerMillionChars: 1,
  authorWindowSeconds: 60,
  authorPagesPerWindow: 10,
  maxSentences: 10,
  maxSentenceChars: 12,
  maxTotalChars: 100,
}

const isCard = (el: { attribs: Record<string, string> }) =>
  el.attribs.class === 'timeline-card-body'

async function japaneseProfile(setting: unknown) {
  const response = await server.fetch(
    new Request(TEST_ORIGIN + '/@owner?lang=ja'),
    { ...env, TRANSLATION_LIMITS: setting } as Env,
  )
  expect(response.status).toBe(200)
  const html = await response.text()
  expect(html).not.toContain('data-translation-hold')
  return parseDocument(html).children
}

test('F50-AC134 F50-AC135 F50-AC292: Given mixed sources and titles, When the profile is served in Japanese, Then both copies stay original and only eligible cards carry both marks', async () => {
  const names = ['talk', 'Sky & sea', null, '   ', '星空', 'Ж', 'x'.repeat(13)]
  const slugs = ['talk', 'sky', 'fallback', 'blank', 'stars', 'other', 'long']
  for (const [i, name] of names.entries())
    await seedPublic(db, slugs[i], 100 - i, name)
  await seedDeck(db, 'external')
  await orm.insert(externalSlides).values({
    deck_id: 'external',
    source_url: 'https://example.org/slides',
    normalized_url: 'https://example.org/slides',
    title: 'External',
    published_at: 1,
  })
  const page = await japaneseProfile(limits)
  const cards = DomUtils.findAll(isCard, page)
  expect(cards).toHaveLength(names.length + 1)
  for (const [i, card] of cards.entries()) {
    const title = [...names, 'External'][i] ?? 'fallback'
    const link = DomUtils.getElementsByTagName('a', card)[0]!
    expect([
      DomUtils.textContent(link).trim(),
      link.attribs['aria-label'],
    ]).toEqual([title.trim(), title])
    const marks = Object.entries(card.attribs).filter(([key]) =>
      key.startsWith('data-translation-'),
    )
    expect(Object.fromEntries(marks)).toEqual(
      i < 2
        ? {
            'data-translation-handle': 'owner',
            'data-translation-slug': slugs[i],
          }
        : {},
    )
  }
})

test.each(['missing', 'invalid', 'stopped', 'same language'])(
  'F50-AC135: Given a profile with no candidates (%s), When served, Then no card is marked and no notice is reserved',
  async (reason) => {
    await seedPublic(db, 'talk', 1, reason === 'same language' ? '空' : 'Sky')
    if (reason === 'stopped')
      await setTranslationAllowed(db, OWNER_ID, false, 1)
    try {
      const setting =
        reason === 'missing' ? undefined : reason === 'invalid' ? {} : limits
      const page = await japaneseProfile(setting)
      expect(DomUtils.findAll(isCard, page)).toHaveLength(1)
      expect(
        DomUtils.findAll(
          (el) =>
            'data-viewer-translation' in el.attribs ||
            Object.keys(el.attribs).some((key) =>
              key.startsWith('data-translation-'),
            ),
          page,
        ),
      ).toEqual([])
    } finally {
      if (reason === 'stopped')
        await setTranslationAllowed(db, OWNER_ID, true, 2)
    }
  },
)

test('F21-AC74: Given a slide that names a cover of its own, When the profile is opened, Then its small copy is shown, and said to be a picture and not a page', async () => {
  const id = await seedPublic(db, 'talk', 100, 'Talk')
  await orm
    .update(deployments)
    .set({ cover_path: 'cover.png' })
    .where(eq(deployments.id, id))
  const page = await (await view('/@owner')).text()
  expect(gatheringSlides(page)[0]?.cover).toBe(`/covers/small/480/${id}.webp`)
  expect(page).toContain('data-own=""')
})

/** The page without its header, which has the menu of the account. */
const mainOf = (page: string) => page.slice(page.indexOf('<main'))

test('F21-AC23: Given the author is signed in, When they open their own profile, Then it shows what a reader sees, without the way to manage slides', async () => {
  await seedPublic(db, 'talk', 100, null)
  const ownPage = await (await view('/@owner', owner)).text()
  const readerPage = await (await view('/@owner')).text()
  for (const manage of ['スライドを管理する', 'href="/my/slides"'])
    expect(mainOf(ownPage)).not.toContain(manage)
  // Nothing but the follow form, which a reader has and the author does not.
  expect(cardLinks(ownPage)).toEqual(['/@owner/talk'])
  expect(cardLinks(readerPage)).toEqual(['/@owner/talk'])
})

test('F21-AC23: Given an author without public decks who is signed in, When they open their own profile, Then the empty list has no way to manage slides', async () => {
  const page = await (await view('/@owner', owner)).text()
  expect(page).toContain('公開中のスライドはまだありません')
  expect(mainOf(page)).not.toContain('href="/my/slides"')
})

test('Given an author without public decks, When their profile is opened, Then it shows an empty list', async () => {
  const response = await view('/@quiet')
  expect(response.status).toBe(200)
  const page = await response.text()
  expect(cardLinks(page)).toEqual([])
  expect(page).not.toMatch(/class="[^"]*color-block/)
  expect(page).not.toContain('color-block-purple')
  expect(page).toMatch(
    /class="empty-state"[\s\S]*公開中のスライドはまだありません/,
  )
})

test('Given a handle nobody holds, When its profile is opened, Then the page says it was not found and does not speak of slides', async () => {
  const response = await view('/@nobody')
  expect(response.status).toBe(404)
  const page = await response.text()
  expect(page).toContain('このページは見つかりません')
  expect(page).not.toContain('資料')
  expect(response.headers.get('X-Robots-Tag')).toBe('noindex')
})

test.each(['/@Owner', '/@owner/', '/%40owner'])(
  'Given the spelling %s, When opened, Then it redirects to the canonical profile',
  async (path) => {
    const response = await view(path)
    expect(response.status).toBe(301)
    expect(response.headers.get('Location')).toBe('/@owner')
  },
)

test("Given a public deck with a title, When its share URL is opened, Then the viewer names it and links to the author's profile", async () => {
  await seedPublic(db, 'talk', 100, 'Good talk')
  const page = await (await view('/@owner/talk')).text()
  expect(page).toContain('<title>Good talk - @owner - slide.community</title>')
  expect(page).toContain('<a class="author-link" href="/@owner">')
  expect(page).toContain('title="Good talk"')
})
