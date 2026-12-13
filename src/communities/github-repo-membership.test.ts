import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { events } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import type { LinkKind } from '../links/link'
import {
  OWNER_ID,
  seedDeck,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { withoutBfMarks } from '../site/test-bf-marks'
import { listEventCommunities } from './event-communities-store'
import { followCommunity } from './follow-store'
import { listCommunityEventIds, listLinkCommunityIds } from './store'
import {
  resetCommunities,
  seedCommunity,
  seedTalkLink,
} from './test-communities'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env
const repo = 'https://github.com/kfly8/slide'
const site = 'https://example.com/'
const id = 10
const bobId = '2'
let owner = ''
let bob = ''

beforeAll(() => applyMigrations(db))
beforeEach(async () => {
  await resetCommunities(db)
  owner = await signIn(env)
  bob = await signIn(env, 'bob', { id: bobId })
})
afterAll(() => platform.dispose())

const community = (links: readonly string[] = [repo]) =>
  seedCommunity(db, { id, handle: 'group', links })

async function publicLink(
  deckId: string,
  url: string,
  kind: LinkKind = 'other',
  user = OWNER_ID,
) {
  await seedPublic(db, deckId, 500, deckId, user)
  await seedTalkLink(db, {
    deckId,
    url,
    kind,
    owner: user,
    title: `Link ${deckId}`,
    linkId: deckId,
  })
}

const open = (path: string, cookie = '') =>
  server.fetch(
    new Request(TEST_ORIGIN + path, { headers: { Cookie: cookie } }),
    env,
  )

async function page(path: string) {
  const response = await open(path)
  expect(response.status).toBe(200)
  return withoutBfMarks(await response.text()).replace(/\s+/g, ' ')
}

test('F30-AC89: Given public links of every kind and two event spellings, When a community is made with their repository, Then each link and its slide are in it', async () => {
  await publicLink('plain', repo)
  await publicLink(
    'article',
    'https://www.GitHub.com/KFLY8/Slide/?tab=readme-ov-file#readme',
    'article',
    bobId,
  )
  await publicLink('meeting', repo + '/', 'event')
  await publicLink('mixed', 'https://github.com/KFly8/slide', 'event', bobId)
  await seedTalkLink(db, {
    deckId: 'article',
    owner: bobId,
    url: repo,
    kind: 'video',
    linkId: 'video',
  })
  await community()
  for (const link of ['plain', 'article', 'meeting', 'mixed', 'video']) {
    expect(await listLinkCommunityIds(db, link)).toEqual([id])
  }
  const eventIds = await listCommunityEventIds(db, id)
  expect(eventIds).toHaveLength(2)
  const matches = await listEventCommunities(db, eventIds)
  for (const event of eventIds) expect(matches.get(event)?.id).toBe(id)

  const slides = await page('/@group/slides')
  expect(slides.match(/class="deck-card"/g)).toHaveLength(4)
  for (const path of [
    'owner/plain',
    'bob/article',
    'owner/meeting',
    'bob/mixed',
  ]) {
    expect(slides).toContain(`href="/@${path}"`)
  }
  const links = await page('/@group')
  // The plain and video links share the lower-case event's page.
  const headings = [
    ...links.matchAll(/<h2> ?<a href="[^"]*" ?>([^<]*)<\/a>/g),
  ].map((match) => match[1])
  expect(headings.sort()).toEqual([
    'Link article',
    'Link meeting',
    'Link mixed',
  ])
})

test('F30-AC89: Given another repository, the GitHub root and a gist, When a community holds a repository, Then none is in by host', async () => {
  await community()
  for (const [deck, url] of [
    ['elsewhere', 'https://github.com/someone/else'],
    ['root', 'https://github.com/'],
    ['gist', 'https://gist.github.com/kfly8/abc'],
  ] as const) {
    await publicLink(deck, url)
    expect(await listLinkCommunityIds(db, deck)).toEqual([])
  }
})

test('F30-AC90: Given repository subpages, sibling names and a .git suffix, When a community holds the repository, Then none is in, even an event', async () => {
  await community()
  for (const [deck, url, kind] of [
    ['issue', repo + '/issues/1', 'article'],
    ['tree', repo + '/tree/main', 'other'],
    ['sibling', 'https://github.com/kfly8/other', 'other'],
    ['prefix', repo + '-other', 'other'],
    ['suffix', repo + '.git', 'other'],
    ['event', repo + '/issues/1', 'event'],
  ] as const) {
    await publicLink(deck, url, kind)
    expect(await listLinkCommunityIds(db, deck)).toEqual([])
  }
})

test('F30-AC90: Given communities holding neighboring repository names, When their links are read, Then each belongs only to its own community', async () => {
  await community()
  await seedCommunity(db, {
    id: 11,
    handle: 'neighbor',
    links: [repo + '-other'],
  })
  await publicLink('first', repo)
  await publicLink('second', repo + '-other')
  expect(await listLinkCommunityIds(db, 'first')).toEqual([id])
  expect(await listLinkCommunityIds(db, 'second')).toEqual([11])
})

async function save(links: readonly string[]) {
  const fields = new URLSearchParams({ name: 'Group', color: 'red' })
  for (const url of links) fields.append('link', url)
  const response = await server.fetch(
    new Request(`${TEST_ORIGIN}/communities/${id}/edit`, {
      method: 'POST',
      headers: { Cookie: owner, Origin: TEST_ORIGIN },
      body: fields,
    }),
    env,
  )
  expect(response.status).toBe(303)
}

async function expectListing(present: boolean) {
  const links = await page('/@group')
  const slides = await page('/@group/slides')
  for (const deck of ['article', 'meeting']) {
    expect(links.includes(`>Link ${deck}</a>`)).toBe(present)
    expect(slides.includes(`href="/@owner/${deck}"`)).toBe(present)
  }
}

test('F30-AC92: Given existing related links, When an admin adds their repository, Then the next load lists their links and slides', async () => {
  await community([site])
  await publicLink('article', repo, 'article')
  await publicLink('meeting', 'https://github.com/KFly8/slide', 'event')
  await expectListing(false)
  await save([site, repo])
  await expectListing(true)
})

test('F30-AC93: Given a held repository, When an admin removes and restores it, Then its links and slides leave and return on the next load', async () => {
  await community([site, repo])
  await publicLink('article', repo, 'article')
  await publicLink('meeting', 'https://github.com/KFly8/slide', 'event')
  await expectListing(true)
  await save([site])
  await expectListing(false)
  await save([site, repo])
  await expectListing(true)
})

test('F30-AC89: F30-AC65: Given a held site and repository, When slides link both, Then both match and the www host stays outside', async () => {
  await community([site, repo])
  await publicLink('site', site + 'post')
  await publicLink('repo', repo)
  await publicLink('www', 'https://www.example.com/post')
  expect(await listLinkCommunityIds(db, 'site')).toEqual([id])
  expect(await listLinkCommunityIds(db, 'repo')).toEqual([id])
  expect(await listLinkCommunityIds(db, 'www')).toEqual([])
})

test('F30-AC89: Given a repository event on a private slide, When membership is read, Then the event has no community', async () => {
  await seedDeck(db, 'secret')
  await seedTalkLink(db, { deckId: 'secret', url: repo, kind: 'event' })
  await community()
  const rows = await drizzle(db).select({ id: events.id }).from(events)
  expect(rows).toHaveLength(1)
  expect(await listCommunityEventIds(db, id)).toEqual([])
  expect(
    (
      await listEventCommunities(
        db,
        rows.map((row) => row.id),
      )
    ).size,
  ).toBe(0)
})

test('F31-AC3: F30-AC89: Given a repository community follower, When a public slide links its repository, Then the follow feed includes the slide', async () => {
  await community()
  await followCommunity(db, { userId: bobId, communityId: id, now: 1 })
  await publicLink('included', repo)
  await publicLink('excluded', repo + '-other')
  const home = await open('/api/home/communities', bob)
  expect(await home.json()).toMatchObject({
    talks: [{ href: '/@owner/included', community: { href: '/@group' } }],
  })
  const feed = await open('/api/home/following-slides', bob)
  expect(await feed.json()).toMatchObject([{ href: '/@owner/included' }])
})
