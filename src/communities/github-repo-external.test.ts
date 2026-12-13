import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { communityRepoLinks, externalTalks } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { githubRepoUrlOf } from '../links/github-repo'
import {
  OWNER_ID,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { externalTalkDestinations } from './external-meeting-store'
import { meetingRepoUrl } from './external-membership-store'
import {
  resetCommunities,
  seedCommunity,
  seedTalkLink,
} from './test-communities'

const platform = await getPlatformProxy<Env>({ persist: false })
const database = platform.env.DB
const db = drizzle(database)
const env = testEnv(platform.env)
const repo = 'https://github.com/kfly8/slide'
const alternate = 'http://www.GitHub.com/KFLY8/Slide/?tab=x#y'
const fields = {
  url: 'https://slides.example/one',
  title: 'Repository meeting talk',
  presenter: 'A',
}
let owner = ''

beforeAll(() => applyMigrations(database))
beforeEach(async () => {
  await resetCommunities(database)
  owner = await signIn(env)
  await seedCommunity(database, { id: 1, handle: 'group', links: [repo] })
})
afterAll(() => platform.dispose())

const add = (meetingUrl: string) =>
  server.fetch(
    new Request(TEST_ORIGIN + '/communities/1/external-talks/new', {
      method: 'POST',
      headers: { Cookie: owner, Origin: TEST_ORIGIN },
      body: new URLSearchParams({ ...fields, meetingUrl }),
    }),
    env,
  )

test('F30-AC89: Given meeting URLs written in many ways, When meetingRepoUrl reads them from external_talks, Then it equals githubRepoUrlOf', async () => {
  const urls = [
    repo,
    alternate,
    'https://github.com./kfly8/slide/',
    'https://github.com:8443/kfly8/slide',
    repo + '/issues/1',
    'https://github.com/kfly8',
    'https://gist.github.com/kfly8/a',
    'https://example.com/kfly8/slide',
    repo + '-other',
    repo + '//',
    repo + '#fragment?query',
    'https://github.com../kfly8/slide',
  ]
  for (const url of urls) {
    await db.insert(externalTalks).values({
      community_id: 1,
      gather_key: url,
      meeting_url: new URL(url).href,
      ...fields,
      normalized_url: fields.url,
      added_by: OWNER_ID,
      created_at: 1,
    })
  }
  expect(
    await db
      .select({ repo: meetingRepoUrl })
      .from(externalTalks)
      .orderBy(externalTalks.id),
  ).toEqual(urls.map((url) => ({ repo: githubRepoUrlOf(url) })))
})

test('F46-AC3: F30-AC89: Given a community holding a repository, When an admin adds an external slide for another spelling of it, Then the community is offered and the slide is saved', async () => {
  expect(
    await externalTalkDestinations(database, OWNER_ID, alternate),
  ).toMatchObject([{ id: 1 }])
  expect((await add(alternate)).status).toBe(303)
  expect(await db.select().from(externalTalks)).toMatchObject([
    { community_id: 1, meeting_url: new URL(alternate).href },
  ])
})

test.each([repo + '/issues/1', repo + '-other'])(
  'F46-AC4: F30-AC90: Given the held repository, When an admin adds a slide at %s, Then the mismatch reason shows and nothing is stored',
  async (meeting) => {
    expect(await externalTalkDestinations(database, OWNER_ID, meeting)).toEqual(
      [],
    )
    const response = await add(meeting)
    expect(response.status).toBe(400)
    expect(await response.text()).toContain('紐づけ用リンク')
    expect(await db.select().from(externalTalks)).toHaveLength(0)
  },
)

test('F46-AC3: F30-AC89: Given a public slide linking the repository, When the admin adds an external slide at its gathering, Then it is saved', async () => {
  // Both URLs gather under the same key, but only the related link names the repository.
  const meeting = repo + '//'
  expect(githubRepoUrlOf(meeting)).toBeNull()
  expect(await externalTalkDestinations(database, OWNER_ID, meeting)).toEqual(
    [],
  )
  await seedPublic(database, 'hosted', 100, 'Hosted')
  await seedTalkLink(database, { deckId: 'hosted', url: repo, kind: 'other' })
  expect(
    await externalTalkDestinations(database, OWNER_ID, meeting),
  ).toMatchObject([{ id: 1 }])
  expect((await add(meeting)).status).toBe(303)
  expect(await db.select().from(externalTalks)).toMatchObject([
    { community_id: 1, meeting_url: meeting },
  ])
})

test('F46-AC20: F30-AC93: Given a saved slide for the repository meeting, When the community removes and restores the repository, Then the slide disappears and returns', async () => {
  const listing = async () => {
    const response = await server.fetch(
      new Request(TEST_ORIGIN + '/@group'),
      env,
    )
    expect(response.status).toBe(200)
    return response.text()
  }
  expect((await add(alternate)).status).toBe(303)
  expect(await listing()).toContain(fields.title)
  await db.delete(communityRepoLinks)
  expect(await listing()).not.toContain(fields.title)
  await db
    .insert(communityRepoLinks)
    .values({ community_id: 1, url: repo, created_at: 2 })
  expect(await listing()).toContain(fields.title)
})
