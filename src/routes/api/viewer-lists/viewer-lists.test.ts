import { followViewerLists } from '../../../share/viewer-lists-test-support'
import { DomUtils, parseDocument } from 'htmlparser2'
import { counting } from '../../../cost/test-counting'
import { setTranslationAllowed } from '../../../translations/author-setting-store'
import { addExternalTalk } from '../../../communities/external-talk-store'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { getPlatformProxy } from '../../../test-platform'
import server from '../../../app/routes'
import { saveCitations } from '../../../citations/store'
import {
  resetCommunities,
  seedCommunity,
  seedTalkLink,
} from '../../../communities/test-communities'
import { blocks, decks, externalSlides, mutes } from '../../../db/schema'
import { applyMigrations } from '../../../db/test-migrations'
import {
  INVITED_ID,
  OWNER_ID,
  seedDeck,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../../../publication/test-support'
import { eq } from 'drizzle-orm'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const orm = drizzle(db)
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env

const EVENT = 'https://kanagawapm.connpass.com/event/410635/'
const OTHER_EVENT = 'https://kanagawapm.connpass.com/event/500/'

let owner = ''
let talkDeployment = ''
beforeAll(() => applyMigrations(db))
beforeEach(async () => {
  await resetCommunities(db)
  // Signing in records the handles `owner` and `bob` that share URLs carry.
  owner = await signIn(env)
  await signIn(env, 'bob', { id: INVITED_ID })
  talkDeployment = await seedPublic(db, 'talk', 100, 'Talk')
  await seedTalkLink(db, {
    deckId: 'talk',
    url: EVENT,
    title: 'Kanagawa.pm #3',
  })
})
afterAll(() => platform.dispose())

const withCommunity = () =>
  seedCommunity(db, {
    id: 77,
    handle: 'kanagawapm',
    name: 'Kanagawa.pm',
    links: ['https://kanagawapm.connpass.com/'],
  })

/** A public deck given as a talk of `url`, published at `at`. */
async function talkOf(
  url: string,
  deck: string,
  at: number,
  author = OWNER_ID,
) {
  await seedPublic(db, deck, at, deck, author)
  await seedTalkLink(db, { deckId: deck, url, owner: author })
}

const viewer = async (cookie = '') => {
  const get = (path: string) =>
    Promise.resolve(
      server.fetch(
        new Request(new URL(path, TEST_ORIGIN), {
          headers: { Cookie: cookie },
        }),
        env,
      ),
    )
  const page = await (await get('/@owner/talk')).text()
  const lists = await followViewerLists(page, get)
  return lists.replace(/\s+/g, ' ').replace(/ >/g, '>').replace(/ </g, '<')
}

/** The decks a section links, in order; null when the section is not drawn. */
function section(page: string, name: 'same-event' | 'same-community') {
  const start = page.indexOf(`<div data-reader-lists="${name}">`)
  expect(start).toBeGreaterThan(0)
  const rest = page.slice(start)
  if (rest.startsWith(`<div data-reader-lists="${name}"></div>`)) return null
  const body = rest.slice(0, rest.indexOf('</section>'))
  return [...body.matchAll(/class="card-title" href="([^"]+)"/g)].map(
    (match) => match[1],
  )
}

const decksOf = (...names: string[]) => names.map((name) => `/@owner/${name}`)

const limits = {
  uncheckedSentencesAccepted: true,
  monthlyBudgetUnits: 100,
  authorMonthlyBudgetUnits: 100,
  unitsPerMillionChars: 1,
  authorWindowSeconds: 60,
  authorPagesPerWindow: 10,
  maxSentences: 10,
  maxSentenceChars: 100,
  maxTotalChars: 1000,
}

async function fragments(mode: 'on' | 'off' | 'hold' = 'on', preview = false) {
  const counted = counting({
    ...env,
    TRANSLATION_LIMITS: mode === 'off' ? undefined : limits,
  } as Env)
  try {
    const url = new URL('/api/viewer-lists/owner/talk', TEST_ORIGIN)
    url.searchParams.set('version', talkDeployment)
    url.searchParams.set('lang', 'ja')
    if (mode === 'hold') url.searchParams.set('hold', '1')
    if (preview) url.searchParams.set('preview', '1')
    const response = await server.fetch(
      new Request(url, {
        headers: preview ? { Cookie: owner } : {},
      }),
      counted.env,
    )
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('private, no-store')
    const { html } = await response.json<{ html: string }>()
    if (mode !== 'hold') {
      expect(html).not.toContain('data-translation-hold')
      expect(html).not.toContain('data-viewer-translation')
    }
    return { html, log: counted.log, usage: counted.usage }
  } finally {
    counted.restore()
  }
}

test('F50-AC161: Given only a later talk is allowed, When hold is requested, Then only the first nonempty heading reserves a row until permission is withdrawn', async () => {
  await seedPublic(db, 'stopped', 200, 'Stopped')
  await saveCitations(db, talkDeployment, [
    { handle: 'owner', slug: 'stopped', page: 0 },
  ])
  await setTranslationAllowed(db, OWNER_ID, false, 1)
  await talkOf(EVENT, 'allowed', 300, INVITED_ID)
  expect((await fragments()).html).not.toContain('data-viewer-translation')
  const { html } = await fragments('hold')
  expect(html.match(/data-translation-hold/g)).toHaveLength(1)
  expect(html.match(/data-viewer-translation/g)).toHaveLength(1)
  expect(html).toMatch(
    /<h2 id="cites">[^<]+<\/h2><div data-viewer-translation=""><div class="viewer-notice" data-idle=""><\/div><\/div><ul/,
  )
  await setTranslationAllowed(db, INVITED_ID, false, 2)
  expect((await fragments('hold')).html).not.toContain(
    'data-viewer-translation',
  )
})

test('F50-AC156, F50-AC157: Given four lists and a mutual citation, When fetched, Then one extra read marks only allowed cards and keeps original names', async () => {
  await withCommunity()
  const id = await seedPublic(db, 'reply', 200, 'Reply & notes', INVITED_ID)
  await saveCitations(db, talkDeployment, [
    { handle: 'bob', slug: 'reply', page: 0 },
  ])
  await saveCitations(db, id, [{ handle: 'owner', slug: 'talk', page: 0 }])
  await seedTalkLink(db, { deckId: 'reply', url: EVENT, owner: INVITED_ID })
  await talkOf(EVENT, 'first', 300, INVITED_ID)
  await talkOf(EVENT, 'second', 400, INVITED_ID)
  await talkOf(EVENT, 'stopped', 500)
  await talkOf(OTHER_EVENT, 'other', 600, INVITED_ID)
  await setTranslationAllowed(db, OWNER_ID, false, 1)

  const off = await fragments('off')
  expect(off.html).not.toContain('data-translation-')
  const { html, usage } = await fragments()
  expect(usage).toMatchObject({
    d1Queries: off.usage.d1Queries + 1,
    d1RowsWritten: 0,
    r2ClassA: 0,
    r2ClassB: 0,
    fetches: 0,
  })
  const cards = DomUtils.findAll(
    (el) => el.attribs.class === 'deck-card',
    parseDocument(html).children,
  )
  expect(cards.map((card) => card.attribs['data-translation-slug'])).toEqual([
    'reply',
    'reply',
    undefined,
    'second',
    'first',
    'other',
  ])
  for (const card of cards) {
    const slug = card.attribs['data-translation-slug']
    const handle = card.attribs['data-translation-handle']
    expect(handle).toBe(slug ? 'bob' : undefined)
    const original = slug === 'reply' ? 'Reply & notes' : (slug ?? 'stopped')
    const byClass = (name: string) =>
      DomUtils.findAll((el) => el.attribs.class === name, card.children)[0]
    expect(DomUtils.textContent(byClass('deck-name'))).toBe(original)
    expect(DomUtils.textContent(byClass('deck-cover-name'))).toBe(original)
    // The visible title supplies the link's accessible name.
    expect(byClass('card-title').attribs['aria-label']).toBeUndefined()
  }
  await setTranslationAllowed(db, INVITED_ID, false, 2)
  expect((await fragments()).html).not.toContain('data-translation-')
})

test('F50-AC156, F50-AC158: Given a mutual citation in both events and nine other talks, When the four lists are fetched, Then only distinct visible versions are checked', async () => {
  await withCommunity()
  const shared = await seedPublic(db, 'shared', 500, 'Shared talk')
  await saveCitations(db, talkDeployment, [
    { handle: 'owner', slug: 'shared', page: 0 },
  ])
  await saveCitations(db, shared, [{ handle: 'owner', slug: 'talk', page: 0 }])
  await seedTalkLink(db, { deckId: 'shared', url: EVENT })
  await seedTalkLink(db, { deckId: 'shared', url: OTHER_EVENT })
  const eventIds: string[] = []
  for (let i = 1; i <= 9; i++) {
    const slug = 'event-' + i
    eventIds.push(await seedPublic(db, slug, 400 - i, 'Event talk ' + i))
    await seedTalkLink(db, { deckId: slug, url: EVENT })
  }
  const other = await seedPublic(db, 'other', 200, 'Other talk')
  await seedTalkLink(db, { deckId: 'other', url: OTHER_EVENT })

  const off = await fragments('off')
  const { html, usage, log } = await fragments()
  expect(usage.d1Queries).toBe(off.usage.d1Queries + 1)
  expect(html.match(/data-translation-slug="shared"/g)).toHaveLength(2)
  expect(html).toContain('data-translation-slug="event-8"')
  expect(html).not.toContain('/@owner/event-9')
  const ids = [shared, ...eventIds.slice(0, 8), other]
  expect(log.flatMap(({ params }) => params)).toContain(JSON.stringify(ids))
})

test('F50-AC158: Given an owner preview, When the lists include a translatable talk, Then no permission check or mark is added', async () => {
  await talkOf(EVENT, 'public', 200)
  const off = await fragments('off', true)
  const { html, usage } = await fragments('on', true)
  expect(html).toContain('/@owner/public')
  expect(html).not.toContain('data-translation-')
  expect(usage.d1Queries).toBe(off.usage.d1Queries)
})

test('F50-AC158: Given an external talk, an F47 registration without a public version and no eligible visible titles, When the four lists are fetched, Then neither external item appears and no permission check or mark is added', async () => {
  await withCommunity()
  expect(
    await addExternalTalk(db, {
      communityId: 77,
      meetingUrl: EVENT,
      url: 'https://slides.example/guest',
      title: 'Guest slides',
      presenter: 'Guest',
      playerUrl: null,
      addedBy: OWNER_ID,
      now: 10,
    }),
  ).toMatchObject({ kind: 'added' })
  await seedDeck(db, 'external')
  await orm.insert(externalSlides).values({
    deck_id: 'external',
    source_url: 'https://example.org/slides',
    normalized_url: 'https://example.org/slides',
    title: 'External slides',
    published_at: 1,
  })
  await seedTalkLink(db, { deckId: 'external', url: EVENT })
  const slugs = ['fallback', 'one', 'two', 'three', 'overflow']
  for (const [i, slug] of slugs.entries()) {
    const title = i === 0 ? null : i === 4 ? 'Hidden title' : '日本語'
    await seedPublic(db, slug, 500 - i, title)
  }
  await saveCitations(
    db,
    talkDeployment,
    [...slugs, 'external'].map((slug) => ({ handle: 'owner', slug, page: 0 })),
  )
  const off = await fragments('off')
  const { html, usage } = await fragments()
  expect(html).toContain('/@owner/fallback')
  expect(html).toContain('日本語')
  expect(html).not.toMatch(/Hidden title|Guest slides|External slides/)
  expect(html).not.toContain('data-translation-')
  expect(usage.d1Queries).toBe(off.usage.d1Queries)
})

test('F24-AC41: Given four other talks of the same event, When the viewer opens, Then both the event’s section and the community’s section stand', async () => {
  await withCommunity()
  for (const [index, deck] of ['e1', 'e2', 'e3', 'e4'].entries())
    await talkOf(EVENT, deck, 200 + index)
  await talkOf(OTHER_EVENT, 'o1', 300)
  const page = await viewer()
  expect(section(page, 'same-event')).toEqual(decksOf('e4', 'e3', 'e2', 'e1'))
  expect(section(page, 'same-community')).toEqual(decksOf('o1'))
  expect(page).toContain('<h2 id="same-event">Kanagawa.pm #3 のほかの発表</h2>')
  expect(page).toContain(
    '<h2 id="same-community">Kanagawa.pm のほかのイベントの発表</h2>',
  )
})

test('F24-AC42: Given three other talks of the same event, When the viewer opens, Then only the community’s section stands, the same event’s talks first', async () => {
  await withCommunity()
  for (const [index, deck] of ['e1', 'e2', 'e3'].entries())
    await talkOf(EVENT, deck, 200 + index)
  // Newer than the event's talks, yet it comes after them.
  await talkOf(OTHER_EVENT, 'o1', 900)
  const page = await viewer()
  expect(section(page, 'same-event')).toBeNull()
  expect(page).not.toContain('のほかの発表</h2>')
  expect(section(page, 'same-community')).toEqual(
    decksOf('e3', 'e2', 'e1', 'o1'),
  )
})

test('F24-AC43: Given an event in no community, When the viewer opens, Then the event’s section alone stands, even with fewer than four talks', async () => {
  await talkOf(EVENT, 'e1', 200)
  const page = await viewer()
  expect(section(page, 'same-event')).toEqual(decksOf('e1'))
  expect(section(page, 'same-community')).toBeNull()
})

test('F24-AC44: Given a community with no other public talk, When the viewer opens, Then neither section is drawn, heading included', async () => {
  await withCommunity()
  const page = await viewer()
  expect(section(page, 'same-event')).toBeNull()
  expect(section(page, 'same-community')).toBeNull()
  expect(page).not.toContain('のほかのイベントの発表')
})

test('F24-AC44: Given ten other talks of the same event and ten of another, When the viewer opens, Then each section holds eight', async () => {
  await withCommunity()
  for (let index = 0; index < 10; index++) {
    await talkOf(EVENT, `e${index}`, 200 + index)
    await talkOf(OTHER_EVENT, `o${index}`, 400 + index)
  }
  const page = await viewer()
  expect(section(page, 'same-event')).toHaveLength(8)
  expect(section(page, 'same-community')).toHaveLength(8)
})

test('F24-AC45: Given talks that are not public, taken down, or by a person the reader blocked, When the reader opens the viewer, Then the sections leave them out and the slides viewed too', async () => {
  await talkOf(EVENT, 'public', 200)
  await talkOf(EVENT, 'blocked', 210, INVITED_ID)
  await talkOf(EVENT, 'hidden', 220)
  await orm.update(decks).set({ hidden_at: 1 }).where(eq(decks.id, 'hidden'))
  await seedDeck(db, 'draft')
  await seedTalkLink(db, { deckId: 'draft', url: EVENT })
  await orm.insert(blocks).values({
    blocker_user_id: OWNER_ID,
    blocked_user_id: INVITED_ID,
    created_at: 1,
  })
  expect(section(await viewer(owner), 'same-event')).toEqual(decksOf('public'))
  // Signed out, no block applies.
  expect(section(await viewer(), 'same-event')).toEqual([
    '/@bob/blocked',
    '/@owner/public',
  ])
})

test('F24-AC45: Given a talk by a person the reader muted, When the reader opens the viewer, Then the sections leave it out', async () => {
  await talkOf(EVENT, 'muted', 200, INVITED_ID)
  await orm.insert(mutes).values({
    muter_user_id: OWNER_ID,
    muted_user_id: INVITED_ID,
    created_at: 1,
  })
  expect(section(await viewer(owner), 'same-event')).toBeNull()
})

test('F24-AC46: Given a talk the slides cite, and one in two of the community’s events, When the viewer opens, Then each shows once', async () => {
  await withCommunity()
  for (const [index, deck] of ['e1', 'e2', 'e3', 'e4'].entries())
    await talkOf(EVENT, deck, 200 + index)
  // e4 is cited by the slides viewed: it stays on the citations alone.
  await saveCitations(db, talkDeployment, [
    { handle: 'owner', slug: 'e4', page: 0 },
  ])
  // e1 is a talk of the other event too: it stays in the event's section.
  await seedTalkLink(db, { deckId: 'e1', url: OTHER_EVENT })
  const page = await viewer()
  expect(page.match(/class="card-title" href="\/@owner\/e4"/g)).toHaveLength(1)
  expect(section(page, 'same-event')).toEqual(decksOf('e3', 'e2', 'e1'))
  expect(section(page, 'same-community')).toBeNull()
})

test('F24-AC47: Given slides in two events, When the viewer opens, Then the event added first decides the sections', async () => {
  await talkOf('https://perl.connpass.com/event/9/', 'later', 200)
  await seedTalkLink(db, {
    deckId: 'talk',
    url: 'https://perl.connpass.com/event/9/',
  })
  await talkOf(EVENT, 'first', 210)
  const page = await viewer()
  expect(section(page, 'same-event')).toEqual(decksOf('first'))
  expect(page).toContain('Kanagawa.pm #3 のほかの発表')
})

test('F24-AC52: Given both sections, When the viewer opens, Then “イベントを見る” and “コミュニティを見る” stand beside their headings', async () => {
  await withCommunity()
  for (const [index, deck] of ['e1', 'e2', 'e3', 'e4'].entries())
    await talkOf(EVENT, deck, 200 + index)
  await talkOf(OTHER_EVENT, 'o1', 300)
  const page = await viewer()
  expect(page).toMatch(
    /<h2 id="same-event">[^<]+<\/h2><a href="\/link\/connpass\.com\/event\/\d+">イベントを見る<\/a>/,
  )
  expect(page).toContain(
    '<h2 id="same-community">Kanagawa.pm のほかのイベントの発表</h2><a href="/@kanagawapm">コミュニティを見る</a>',
  )
})
