import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import {
  resetCommunities,
  seedCommunity,
  seedTalkLink,
} from '../communities/test-communities'
import { externalTalks } from '../db/schema'
import { linkTargetOf } from '../links/link-address'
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

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env

beforeAll(() => applyMigrations(db))
beforeEach(async () => {
  await resetCommunities(db)
  // Signing in records the handle `owner` that share URLs carry.
  await signIn(env)
  await seedPublic(db, 'talk', 100, 'Talk')
})
afterAll(() => platform.dispose())

const viewer = async (path: string, cookie: string) =>
  (
    await (
      await server.fetch(
        new Request(TEST_ORIGIN + path, { headers: { Cookie: cookie } }),
        env,
      )
    ).text()
  )
    .replace(/\s+/g, ' ')
    .replace(/ >/g, '>')
    .replace(/ </g, '<')

/** The part with who spoke, and the links under the slides. */
async function parts(path = '/@owner/talk', cookie = '') {
  const page = await viewer(path, cookie)
  const from = page.indexOf('<div class="viewer-author">')
  return {
    page,
    who: page.slice(from, page.indexOf('class="stage"', from)),
    links: /<section class="related-links"[^]*?<\/section>/.exec(page)?.[0],
  }
}

test('F24-AC57: Given a slide whose related link is an event of a community, When its viewer opens, Then the event stands once, under the name of the author, and the community nowhere', async () => {
  await seedCommunity(db, {
    id: 77,
    handle: 'kanagawapm',
    name: 'Kanagawa Perl Mongers',
    links: ['https://kanagawapm.connpass.com/'],
  })
  await seedTalkLink(db, {
    deckId: 'talk',
    url: 'https://kanagawapm.connpass.com/event/410635/',
    title: 'Kanagawa.pm #3',
  })
  const { page, who, links } = await parts()
  expect(who).toMatch(
    /class="author-link".*<\/a><a class="author-event" href="\/link\/connpass\.com\/event\/410635"[^>]*>.*<span>Kanagawa\.pm #3<\/span><\/a>/,
  )
  expect(page.split('>Kanagawa.pm #3<')).toHaveLength(2)
  expect(page).not.toContain('Kanagawa Perl Mongers')
  expect(links).toBeUndefined()
})

test('F24-AC58, F27-AC93: Given a slide in two events, When its viewer opens, Then the one that was linked first stands under the name, and the other among the links', async () => {
  await seedTalkLink(db, {
    deckId: 'talk',
    url: 'https://perl.connpass.com/event/2/',
    title: 'Second added first',
  })
  await seedTalkLink(db, {
    deckId: 'talk',
    url: 'https://perl.connpass.com/event/1/',
    title: 'First added second',
  })
  const { who, links } = await parts()
  expect(who).toContain('>Second added first<')
  expect(who).not.toContain('First added second')
  expect(links).toContain('>First added second<')
  expect(links).not.toContain('Second added first')
})

test('F24-AC57, F27-AC53: Given an event that only slides nobody else may open are linked to, When their author opens them, Then it leads to the event itself, which is asked about', async () => {
  await seedDeck(db, 'draft')
  const deployment = await seedDeployment(db, 'draft')
  const url = 'https://perl.connpass.com/event/9/'
  await seedTalkLink(db, { deckId: 'draft', url, title: 'Next month' })
  const { page, who } = await parts(
    `/@owner/draft?v=${deployment}`,
    await signIn(env),
  )
  expect(who).toMatch(
    new RegExp(`class="author-event" href="${url}"[^>]* data-link-check=""`),
  )
  expect(who).toContain('>Next month<')
  expect(page).toContain('class="link-check"')
})

const group = 'https://group.example/conf'
const wwwGroup = 'https://www.group.example/conf'
test.each([
  [
    'an event',
    'https://perl.connpass.com/event/9/',
    ['https://perl.connpass.com/event/9/'],
    '/link/connpass.com/event/9',
  ],
  [
    'an event, and another with no www. before it',
    wwwGroup,
    [group, wwwGroup],
    '/link/www.group.example/conf',
  ],
  [
    'only the event with no www. before it',
    wwwGroup,
    [group],
    '/link/group.example/conf',
  ],
])(
  'F24-AC57, F45-AC39, F45-AC35: Given pages for slides on another site alone of %s, When an author opens slides of it that nobody else may, Then it leads to its own, or else to the one there is',
  async (_, url, meetings, page) => {
    const cookie = await signIn(env)
    await seedCommunity(db, {
      id: 5,
      handle: 'perl',
      links: ['https://perl.connpass.com/', group, wwwGroup].map(
        (link) => new URL('/', link).href,
      ),
    })
    for (const [n, meeting] of meetings.entries())
      await drizzle(db)
        .insert(externalTalks)
        .values({
          community_id: 5,
          gather_key: linkTargetOf(meeting).eventKey!,
          meeting_url: meeting,
          url: 'https://slides.example/' + n,
          normalized_url: 'https://slides.example/' + n,
          title: 'Elsewhere',
          presenter: '',
          added_by: OWNER_ID,
          created_at: 1,
        })
    await seedDeck(db, 'draft')
    const deployment = await seedDeployment(db, 'draft')
    await seedTalkLink(db, { deckId: 'draft', url, title: 'Next month' })
    const { who } = await parts(`/@owner/draft?v=${deployment}`, cookie)
    expect(who).toContain(`class="author-event" href="${page}"`)
    // And it is there.
    const answer = await server.fetch(new Request(TEST_ORIGIN + page), env)
    expect(answer.status).toBe(200)
  },
)

test('F24-AC57: Given a slide with no event, When its viewer opens, Then nothing stands under the name', async () => {
  expect((await parts()).page).not.toContain('author-event"')
})
