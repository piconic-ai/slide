import { eq, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import { gatherKeyOf, linkHostOf } from '../links/gather'
import { githubRepoUrlOf } from '../links/github-repo'
import { normalizedUrlOf } from '../links/normalize'
import { sanitizedUrlOf } from '../links/sanitize'
import { seedDeck } from '../publication/test-support'
import { parseHttpsUrl } from '../share/https-url'
import {
  communities,
  communityLinks,
  communityRepoLinks,
  relatedLinks,
} from './schema'
import { applyMigrations } from './test-migrations'

const platform = await getPlatformProxy<Env>({ persist: false })
const database = platform.env.DB
const orm = drizzle(database)
afterAll(() => platform.dispose())

const before = '0088_sticky_notes_one_per_page.sql'
const hrefs = [
  'https://github.com/kfly8/slide',
  'https://www.github.com/kfly8/slide',
  'https://github.com/kfly8/slide/',
  'https://github.com/KFly8/Slide',
  'https://GitHub.COM/kfly8/slide',
  'https://github.com/kfly8/slide?tab=readme-ov-file',
  'https://github.com/kfly8/slide#readme',
  'https://github.com/kfly8/slide/?tab=x#y?z',
  'https://github.com./kfly8/slide',
  'https://github.com:443/kfly8/slide',
  'https://github.com/kfly8/slide.git',
  'https://github.com/orgs/x',
  'https://github.com/kfly8/%E3%82%B9',
  'https://github.com/kfly8/%e3%82%b9',
  'https://github.com/kfly8/slide/issues/1',
  'https://github.com/kfly8/slide/tree/main',
  'https://github.com/kfly8/slide/releases',
  'https://github.com/kfly8',
  'https://github.com/',
  'https://github.com',
  'https://github.com//slide',
  'https://github.com/kfly8//',
  'https://github.com/kfly8/slide//',
  'https://github.com:8443/kfly8/slide',
  'https://user@github.com/kfly8/slide',
  'https://u:p@github.com/kfly8/slide',
  'https://www.www.github.com/kfly8/slide',
  'https://github.com.evil.example/kfly8/slide',
  'https://notgithub.com/kfly8/slide',
  'https://gist.github.com/kfly8/abc',
  'https://api.github.com/repos/kfly8/slide',
  'https://github.com/kfly8/slide/?a=1?b#c',
  'https://github.com/kfly8/slide#a/b',
  'https://github.com/a/b/',
  'https://www.github.com/A/B?tab=readme-ov-file',
  'https://github.com/kfly8/slide-other',
  'https://example.com/kfly8/slide',
  'https://kfly8.github.io/slide/',
  'https://connpass.com/event/1/',
].flatMap((typed) => {
  const parsed = parseHttpsUrl(typed, 2000)
  if (parsed.ok) return [parsed.url]
  // Credential-bearing examples cannot become historical related links.
  if (parsed.reason === 'credentials' && githubRepoUrlOf(typed) === null)
    return []
  throw new Error(`Unexpected refusal for ${typed}: ${parsed.reason}`)
})

const historicalLinks = () =>
  orm.all(sql`SELECT id, deck_id, kind, url, normalized_url,
  sanitized_url, gather_key, link_host, title, position, created_at
  FROM related_links ORDER BY position`)
const historicalCommunityLinks = () =>
  orm.select().from(communityLinks).orderBy(communityLinks.id)
let linksBefore: Awaited<ReturnType<typeof historicalLinks>>
let communitiesBefore: Awaited<ReturnType<typeof historicalCommunityLinks>>

beforeAll(async () => {
  await applyMigrations(database, { until: before })
  await seedDeck(database, 'talk')
  for (const [position, url] of hrefs.entries()) {
    await orm.run(sql`INSERT INTO related_links
      (id, deck_id, kind, url, normalized_url, sanitized_url, gather_key, link_host, title, position, created_at)
      VALUES (${String(position)}, 'talk', 'other', ${url}, ${normalizedUrlOf(url)},
        ${sanitizedUrlOf(url)}, ${gatherKeyOf(url)}, ${linkHostOf(url)}, NULL, ${position + 1}, 1)`)
  }
  await orm.run(sql`INSERT INTO related_links (id, deck_id, kind, url, position, created_at)
    VALUES ('no-host', 'talk', 'other', 'https://github.com/owner/repo', ${hrefs.length + 1}, 1)`)
  await orm.insert(communities).values([
    { id: 1, name: 'One', color: 'red', created_at: 1 },
    { id: 2, name: 'Two', color: 'red', created_at: 1 },
  ])
  await orm.insert(communityLinks).values({
    community_id: 1,
    url: 'https://one.connpass.com/',
    kind: 'connpass',
    host: 'one.connpass.com',
    created_at: 1,
  })
  linksBefore = await historicalLinks()
  communitiesBefore = await historicalCommunityLinks()
  await applyMigrations(database, { after: before })
}, 60000)

test('F30-AC89: Given related links kept before 0089, When 0089 is applied, Then repo_url of each equals githubRepoUrlOf(url)', async () => {
  const rows = await orm
    .select({ url: relatedLinks.url, repo: relatedLinks.repo_url })
    .from(relatedLinks)
    .where(sql`${relatedLinks.link_host} IS NOT NULL`)
    .orderBy(relatedLinks.position)
  expect(rows).toEqual(
    hrefs.map((url) => ({ url, repo: githubRepoUrlOf(url) })),
  )
})

test('Given a related link whose link_host is NULL, When 0089 is applied, Then repo_url stays NULL', async () => {
  expect(
    await orm
      .select({ repo: relatedLinks.repo_url })
      .from(relatedLinks)
      .where(eq(relatedLinks.id, 'no-host'))
      .get(),
  ).toEqual({ repo: null })
})

test('Given the data before 0089, When it is applied, Then related links and community links keep their rows and values', async () => {
  expect(await historicalLinks()).toEqual(linksBefore)
  expect(await historicalCommunityLinks()).toEqual(communitiesBefore)
})

test('Given community_repo_links, When URLs are written, Then only a lowercase GitHub URL is kept and a second community cannot hold it', async () => {
  const insert = (community_id: number, url: string) =>
    orm
      .insert(communityRepoLinks)
      .values({ community_id, url, created_at: 1 })
      .run()
  const url = 'https://github.com/owner/repo'
  await insert(1, url)
  await expect(insert(2, 'https://github.com/Owner/repo')).rejects.toThrow()
  await expect(insert(2, 'https://example.com/owner/repo')).rejects.toThrow()
  await expect(insert(2, url)).rejects.toThrow()
  expect(
    await orm
      .select({
        url: communityRepoLinks.url,
        community: communityRepoLinks.community_id,
      })
      .from(communityRepoLinks),
  ).toEqual([{ url, community: 1 }])
})
