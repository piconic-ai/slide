import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import {
  resetCommunities,
  seedCommunity,
  seedTalkLink,
} from '../communities/test-communities'
import { applyMigrations } from '../db/test-migrations'
import {
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { withoutBfMarks } from '../site/test-bf-marks'
import { linkPagePath } from './link-address'
import { gatheringHead } from './test-gathering-page'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env
const repo = 'https://github.com/kfly8/slide'
beforeAll(() => applyMigrations(db))
beforeEach(async () => {
  await resetCommunities(db)
  await signIn(env)
  await seedPublic(db, 'talk', 100, 'Talk')
})
afterAll(() => platform.dispose())

const hold = () =>
  seedCommunity(db, {
    id: 77,
    handle: 'readers',
    name: 'Readers',
    links: [repo],
  })
const add = (url = repo) =>
  seedTalkLink(db, { deckId: 'talk', title: 'Project', url, kind: 'other' })
const open = (path: string) =>
  server.fetch(new Request(TEST_ORIGIN + path), env)
async function html(path: string) {
  const response = await open(path)
  expect(response.status).toBe(200)
  return withoutBfMarks(await response.text())
}
async function viewerLinks() {
  const body = await html('/@owner/talk')
  const section =
    /<section class="related-links"[^>]*>([\s\S]*?)<\/section>/.exec(body)
  expect(section).not.toBeNull()
  return section?.[1] ?? ''
}

test.each([repo, 'https://www.GitHub.com/KFLY8/Slide/?tab=readme-ov-file'])(
  'F30-AC94: F45-AC45: Given a held repository written as %s on one author’s slide, When the viewer opens, Then one card names the community and leads to the link page',
  async (url) => {
    await add(url)
    await hold()
    const section = await viewerLinks()
    expect(section.match(/<a\b[^>]*>/g)).toEqual([
      `<a class="related-link-card" href="${linkPagePath(url)}" title="Readers Project">`,
    ])
    expect(section).toMatch(/>Readers<[^]*>Project<[^]*<\/a>/)
  },
)

test('F30-AC94: Given a repository held by no community, When the viewer opens, Then only the plain link appears', async () => {
  await add()
  expect((await viewerLinks()).match(/<a\b[^>]*>/g)).toEqual([
    expect.stringContaining(`class="related-link" href="${repo}"`),
  ])
})

test('F30-AC94: F45-AC4: F45-AC55: Given a held repository on one author’s slide, When its link page opens, Then the line over its heading links to the community', async () => {
  await add()
  await hold()
  expect(gatheringHead(await html(linkPagePath(repo)))).toMatchObject({
    whose: 'RReaders',
    community: '/@readers',
  })
})

test('F30-AC90: Given an issue on a held repository, When the viewer opens, Then there is no community card or link page', async () => {
  const issue = repo + '/issues/1'
  await add(issue)
  await hold()
  expect((await viewerLinks()).match(/<a\b[^>]*>/g)).toEqual([
    expect.stringContaining(`class="related-link" href="${issue}"`),
  ])
  expect((await open(linkPagePath(issue))).status).toBe(404)
})

test('F45-AC4: F44-AC37: Given a held repository on two slides of one author, When the top page opens, Then they are the poster of its page', async () => {
  await add()
  await seedPublic(db, 'again', 200, 'Again')
  await seedTalkLink(db, { deckId: 'again', url: repo, kind: 'other' })
  await hold()
  const poster = /<section class="poster">([\s\S]*?)<\/section>/.exec(
    await html('/'),
  )?.[1]
  expect(
    [...(poster ?? '').matchAll(/<a [^>]*href="([^"]+)"/g)].map(
      ([, href]) => href,
    ),
  ).toEqual([linkPagePath(repo), '/@owner/again', '/@owner/talk'])
})
