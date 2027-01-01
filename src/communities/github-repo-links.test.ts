import { DomUtils, parseDocument } from 'htmlparser2'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { communities, communityLinks, communityRepoLinks } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { signIn, TEST_ORIGIN, testEnv } from '../publication/test-support'
import { withoutBfMarks } from '../site/test-bf-marks'
import { resetCommunities, seedCommunity } from './test-communities'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const orm = drizzle(db)
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env
const repo = 'https://github.com/kfly8/slide'
const spelling = 'https://www.GitHub.com/KFLY8/Slide/?tab=readme-ov-file'
const site = 'https://kanagawa.pm/'
let owner = ''
beforeAll(() => applyMigrations(db))
beforeEach(async () => {
  await resetCommunities(db)
  owner = await signIn(env)
})
afterAll(() => platform.dispose())

const get = (path: string) =>
  server.fetch(
    new Request(TEST_ORIGIN + path, { headers: { Cookie: owner } }),
    env,
  )
const post = (path: string, fields: URLSearchParams) =>
  server.fetch(
    new Request(TEST_ORIGIN + path, {
      method: 'POST',
      headers: { Cookie: owner, Origin: TEST_ORIGIN },
      body: fields,
    }),
    env,
  )
const make = (handle: string, links: string[], query = '') => {
  const fields = new URLSearchParams({ handle, name: handle })
  for (const link of links) fields.append('link', link)
  return post('/communities/new' + query, fields)
}
const edit = (links: string[]) => {
  const fields = new URLSearchParams({ name: 'Group' })
  for (const link of links) fields.append('link', link)
  return post('/communities/10/edit', fields)
}
const repositories = () =>
  orm.select({ url: communityRepoLinks.url }).from(communityRepoLinks)
const sites = () => orm.select({ url: communityLinks.url }).from(communityLinks)

test('F30-AC82: Given a repository as the link, When the form is sent, Then the community is made, and the repository is kept once in community_repo_links in its one spelling', async () => {
  const response = await make('group', [spelling])
  expect(response.status).toBe(303)
  expect(await repositories()).toEqual([{ url: repo }])
  expect(await sites()).toEqual([])
  const page = await get('/@group')
  expect(page.status).toBe(200)
  const places = DomUtils.findOne(
    (el) => el.attribs.class === 'facts',
    parseDocument(await page.text()).children,
  )
  const links = DomUtils.findAll(
    (el) => el.name === 'a',
    places?.children ?? [],
  )
  expect(
    links.map((link) => [link.attribs.href, DomUtils.textContent(link)]),
  ).toEqual([[repo, 'github.com/kfly8/slide']])
})

test('F30-AC85: Given two spellings of one repository in one form, When it is sent, Then one row is kept', async () => {
  expect((await make('group', [repo, spelling])).status).toBe(303)
  expect(await repositories()).toEqual([{ url: repo }])
})

const notRepo =
  'GitHub は、リポジトリの URL(https://github.com/<owner>/<repo>)を入れてください。'
const reserved =
  'GitHub のサービスのページの URL は、リポジトリではないので入れられません。'
const badName =
  'GitHub のリポジトリの名前として使えない形です(<owner> は 39 文字まで、<repo> は 100 文字まで、末尾に .git を付けない)。'
test.each([
  ['https://github.com/kfly8', notRepo, ''],
  [repo + '/issues/1', notRepo, ''],
  ['https://github.com/orgs/piconic-ai', reserved, ''],
  ['https://github.com/features/copilot', reserved, ''],
  [repo + '.git', badName, ''],
  [`https://github.com/${'a'.repeat(40)}/x`, badName, ''],
  [
    'https://github.com/kfly8',
    'For GitHub, enter a repository’s address (https://github.com/<owner>/<repo>).',
    '?lang=en',
  ],
])(
  'F30-AC86: F30-AC87: F30-AC88: F30-AC39: Given the link %s, When the form is sent, Then the field is marked, the reason shows under it, what was typed stays, and nothing is made',
  async (link, reason, query) => {
    const response = await make('group', [site, link], query)
    expect(response.status).toBe(400)
    const body = await response.text()
    expect(body).toContain(
      'aria-invalid="true" aria-describedby="community-link-1-error"',
    )
    const error = DomUtils.findOne(
      (el) => el.attribs.id === 'community-link-1-error',
      parseDocument(body).children,
    )
    expect(error && DomUtils.textContent(error).trim()).toBe(reason)
    expect(body).toContain(`value="${link}"`)
    expect(await orm.select().from(communities)).toEqual([])
  },
)

test('F30-AC91: F30-AC13: Given a repository another community holds, When it is sent in another spelling on the making page and on the edit page, Then the field names that community, links to it, and nothing is saved', async () => {
  const held = 'https://github.com/honojs/hono'
  const otherSpelling = 'https://GITHUB.com/HonoJS/Hono/'
  await seedCommunity(db, { id: 9, handle: 'hono', links: [held] })
  await seedCommunity(db, { id: 10, handle: 'group', links: [site] })
  for (const response of [
    await make('another', [otherSpelling]),
    await edit([otherSpelling]),
  ]) {
    expect(response.status).toBe(409)
    const body = withoutBfMarks(await response.text()).replace(/\s+/g, ' ')
    expect(body).toContain('aria-describedby="community-link-0-error"')
    expect(body).toContain(
      'このリンクは <a href="/@hono" target="_blank" rel="noopener">slide.community/@hono</a> がすでに使っています。',
    )
  }
  expect(await orm.select().from(communities)).toHaveLength(2)
  expect(await repositories()).toEqual([{ url: held }])
  expect(await sites()).toEqual([{ url: site }])
})

test('F30-AC91: Given two communities made at once with one repository, When both are sent, Then exactly one holds it', async () => {
  const results = await Promise.all([
    make('one', [repo]),
    make('two', [spelling]),
  ])
  expect(results.map((response) => response.status).sort()).toEqual([303, 409])
  const made = await orm.select({ id: communities.id }).from(communities)
  expect(made).toHaveLength(1)
  expect(await orm.select().from(communityRepoLinks)).toEqual([
    expect.objectContaining({ url: repo, community_id: made[0]?.id }),
  ])
})

test('F30-AC71: Given a community holding a repository, When it is deleted, Then community_repo_links has no row of it, and another community can take the repository', async () => {
  await seedCommunity(db, { id: 10, handle: 'group', links: [repo] })
  expect(
    (
      await post(
        '/communities/10/delete',
        new URLSearchParams({ confirm: 'group' }),
      )
    ).status,
  ).toBe(303)
  expect(await repositories()).toEqual([])
  expect((await make('another', [spelling])).status).toBe(303)
  expect(await repositories()).toEqual([{ url: repo }])
})

test('Given a community holding a site, When the edit adds a repository, spells it another way, and then drops it, Then community_repo_links follows each step and community_links keeps the site', async () => {
  await seedCommunity(db, { id: 10, handle: 'group', links: [site] })
  const original = await orm.select().from(communityLinks)
  expect((await edit([site, repo])).status).toBe(303)
  const added = await orm.select().from(communityRepoLinks)
  expect(added).toEqual([
    expect.objectContaining({ community_id: 10, url: repo }),
  ])
  expect((await edit([site, spelling])).status).toBe(303)
  expect(await orm.select().from(communityRepoLinks)).toEqual(added)
  expect((await edit([site])).status).toBe(303)
  expect(await repositories()).toEqual([])
  expect(await orm.select().from(communityLinks)).toEqual(original)
})

test('Given a community holding a repository, When one edit keeps it and adds another, and the next swaps them, Then community_repo_links holds exactly the repositories of the last save', async () => {
  const other = 'https://github.com/kfly8/other'
  await seedCommunity(db, { id: 10, handle: 'group', links: [site, repo] })
  const urls = async () => (await repositories()).map((row) => row.url).sort()
  expect((await edit([site, repo, other])).status).toBe(303)
  expect(await urls()).toEqual([other, repo])
  expect((await edit([site, 'https://github.com/KFLY8/Other/'])).status).toBe(
    303,
  )
  expect(await urls()).toEqual([other])
  expect(await sites()).toEqual([{ url: site }])
})

test('Given an account export of a community admin, Then the repository is among the community’s links with the kind github', async () => {
  await seedCommunity(db, { id: 10, handle: 'group', links: [repo, site] })
  const response = await get('/account/export/account.json')
  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({
    managedCommunities: [
      {
        handle: 'group',
        links: [
          { kind: 'web', url: site },
          { kind: 'github', url: repo },
        ],
      },
    ],
  })
})
