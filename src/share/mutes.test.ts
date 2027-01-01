import { gatheringSlides } from '../links/test-gathering-page'
import { withoutBfMarks } from '../site/test-bf-marks'
import { followViewerLists } from './viewer-lists-test-support'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { accounts, citations, mutes, suspensions } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  INVITED_ID,
  OWNER_ID,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'

const platform = await getPlatformProxy<Env>({ persist: false })
const database = platform.env.DB
const db = drizzle(database)
const CAROL_ID = '999'
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env
let alice = ''
let carol = ''
const deploymentsByLink = new Map<string, string>()

const get = (path: string, cookie?: string) =>
  server.fetch(
    new Request(new URL(path, TEST_ORIGIN), {
      headers: cookie ? { Cookie: cookie } : {},
    }),
    env,
  )

// All three recommendation lists contain Bob first, followed by Carol's
// five talks. With four slots, muting Bob must promote a talk and change
// the overflow count in every list.
async function seedRecommendations() {
  const main = await seedPublic(database, 'main', 1, 'Main', OWNER_ID)
  const talks = [
    { owner: INVITED_ID, handle: 'bob', slug: 'bob-talk' },
    ...[1, 2, 3, 4, 5].map((n) => ({
      owner: CAROL_ID,
      handle: 'carol',
      slug: `carol-${n}`,
    })),
  ]
  for (const [index, { owner, handle, slug }] of talks.entries()) {
    const id = await seedPublic(database, slug, 100 - index, slug, owner)
    deploymentsByLink.set(`/@${handle}/${slug}`, id)
    await db.insert(citations).values([
      { deployment_id: main, target_handle: handle, target_slug: slug },
      { deployment_id: id, target_handle: 'alice', target_slug: 'main' },
    ])
  }
}

beforeAll(async () => {
  await applyMigrations(database)
  alice = await signIn(env, 'alice')
  carol = await signIn(env, 'carol', { id: CAROL_ID })
  expect(alice).not.toBe('')
  expect(carol).not.toBe('')
  await db.insert(accounts).values({
    user_id: INVITED_ID,
    handle: 'bob',
    created_at: 1,
  })
  await seedRecommendations()
  await seedPublic(database, 'standalone', 0, 'Standalone', OWNER_ID)
  await db.insert(mutes).values({
    muter_user_id: OWNER_ID,
    muted_user_id: INVITED_ID,
    created_at: 200,
  })
})
afterAll(() => platform.dispose())

async function expectRecent(cookie: string, links: string[]) {
  const response = await get('/api/public/slides', cookie)
  expect(response.status).toBe(200)
  expect(response.headers.get('Cache-Control')).toBe(
    cookie ? 'private, no-cache' : 'public, max-age=60',
  )
  expect(response.headers.get('Vary')).toBe('Cookie')
  expect(await response.json()).toEqual(
    links.map((href) => expect.objectContaining({ href })),
  )
}

const READER_LISTS = ['cited-by', 'cites']

/**
 * What the viewer of /@alice/main lists for a reader on each side of the
 * citations: the cards of the decks it cites and of the decks citing it, and
 * the count of the ones left over.
 */
async function expectRecommendations(
  cookie: string,
  links: string[],
  more: number,
) {
  const initial = await (await get('/@alice/main', cookie)).text()
  const page = await followViewerLists(initial, (url) => get(url, cookie))
  for (const name of READER_LISTS) {
    const list =
      new RegExp(
        `<div data-reader-lists="${name}">([\\s\\S]*?)</div>\\s*(?:<div (?:class="posters" )?data-reader-lists|</main>)`,
      ).exec(page)?.[1] ?? ''
    const cards = [
      ...withoutBfMarks(list).matchAll(
        /<a class="[^"]* slide"[^>]* href="([^"]+)"[\s\S]*?<img\s[^>]*src="([^"]+)"/g,
      ),
    ]
    expect(cards.map((card) => card[1])).toEqual(links)
    // Each card shows the cover of the version readers see.
    for (const [, link, cover] of cards)
      expect(cover).toBe(
        `/covers/small/480/${deploymentsByLink.get(link)}.webp`,
      )
    expect(
      /<p class="citations-more">\s*ほか (\d+) 件\s*<\/p>/.exec(list)?.[1] ??
        '0',
    ).toBe(String(more))
  }
}

const bobTalk = '/@bob/bob-talk'
const carolTalks = [1, 2, 3, 4, 5].map((n) => `/@carol/carol-${n}`)

test('F19-AC2, F24-AC8: Given Alice muted Bob, When she loads recent decks and opens her deck, Then only visible decks fill the recommendations and their overflow counts', async () => {
  await expectRecent(alice, [
    ...carolTalks,
    '/@alice/main',
    '/@alice/standalone',
  ])
  await expectRecommendations(alice, carolTalks.slice(0, 4), 1)
})

test.each(['Carol', 'an anonymous reader'])(
  'F19-AC2: Given a deck without recommendations, When %s opens it, Then both reader lists are present without content',
  async (reader) => {
    const response = await get(
      '/@alice/standalone',
      reader === 'Carol' ? carol : '',
    )
    expect(response.status).toBe(200)
    const page = await response.text()
    const emptyKeys = [
      ...page.matchAll(
        /<(\w+)\b[^>]*\bdata-reader-lists="([^"]+)"[^>]*>\s*<\/\1>/g,
      ),
    ].map((match) => match[2])
    // With no event, the sections of other talks stand empty too (F24-AC44).
    expect(emptyKeys.sort()).toEqual(
      [...READER_LISTS, 'same-community', 'same-event'].sort(),
    )
  },
)

test('F19-AC3: Given Alice muted Bob, When she opens his share URL and profile directly, Then his deck opens and his profile lists it', async () => {
  const deck = await get(bobTalk, alice)
  expect(deck.status).toBe(200)
  expect(await deck.text()).toContain('property="og:title" content="bob-talk"')
  const profile = await get('/@bob', alice)
  expect(profile.status).toBe(200)
  expect(
    gatheringSlides(await profile.text()).map(({ href }) => href),
  ).toContain(bobTalk)
})

test.each(['Carol', 'an anonymous reader'])(
  'F19-AC4: Given Alice muted Bob, When %s loads the same lists, Then Bob is still shown and counted and the recent response varies by cookie',
  async (reader) => {
    const cookie = reader === 'Carol' ? carol : ''
    await expectRecent(cookie, [
      bobTalk,
      ...carolTalks,
      '/@alice/main',
      '/@alice/standalone',
    ])
    await expectRecommendations(
      reader === 'Carol' ? carol : '',
      [bobTalk, ...carolTalks.slice(0, 3)],
      2,
    )
  },
)

test('F19-AC2: Given Alice is suspended after muting Bob, When she requests recent decks and opens a public deck, Then both remain readable and the recent list respects her mute', async () => {
  await db.insert(suspensions).values({
    user_id: OWNER_ID,
    reason: 'suspended',
    suspended_at: 300,
    suspended_by: 'operator',
  })
  try {
    await expectRecent(alice, carolTalks)
    expect((await get(bobTalk, alice)).status).toBe(200)
  } finally {
    await db.delete(suspensions).where(eq(suspensions.user_id, OWNER_ID))
  }
})

test('F19-AC4: Given a deck page shaped by one reader’s mutes, When a signed-in reader and an anonymous reader open it, Then only the signed-in reader’s page is marked private', async () => {
  const signedIn = await get('/@alice/main', alice)
  // The site adds no-transform to every page.
  expect(signedIn.headers.get('Cache-Control')).toMatch(/^private, no-cache\b/)
  const anonymous = await get('/@alice/main')
  expect(anonymous.headers.get('Cache-Control')).toMatch(/^no-cache\b/)
})
