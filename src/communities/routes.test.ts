import { DomUtils, parseDocument } from 'htmlparser2'
import { counting } from '../cost/test-counting'
import { setTranslationAllowed } from '../translations/author-setting-store'
import { withoutBfMarks } from '../site/test-bf-marks'
import { gatheringSlides } from '../links/test-gathering-page'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import {
  blocks,
  communities,
  communityAdmins,
  communityFollows,
  handles,
  mutes,
} from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { addExternalTalk } from './external-talk-store'
import {
  OWNER_ID,
  seedDeck,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import {
  resetCommunities,
  seedCommunity,
  seedTalkLink,
} from './test-communities'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const orm = drizzle(db)
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env

const BOB = '2'
let owner = ''
let bob = ''
beforeAll(() => applyMigrations(db))
beforeEach(async () => {
  await resetCommunities(db)
  owner = await signIn(env)
  bob = await signIn(env, 'bob', { id: BOB })
})
afterAll(() => platform.dispose())

const open = (path: string, cookie = '') =>
  server.fetch(
    new Request(`${TEST_ORIGIN}${path}`, {
      headers: cookie ? { Cookie: cookie } : {},
    }),
    env,
  )
const flat = async (response: Response) =>
  (await response.text()).replace(/\s+/g, ' ')
const post = (
  path: string,
  fields: ReadonlyArray<readonly [string, string]>,
  cookie = owner,
) =>
  server.fetch(
    new Request(`${TEST_ORIGIN}${path}`, {
      method: 'POST',
      headers: {
        ...(cookie ? { Cookie: cookie } : {}),
        Origin: TEST_ORIGIN,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams(fields.map(([k, v]) => [k, v])).toString(),
    }),
    env,
  )
const make = (
  handle: string,
  links: readonly string[],
  extra: ReadonlyArray<readonly [string, string]> = [],
  cookie = owner,
  name = 'Kanagawa.pm',
) =>
  post(
    '/communities/new',
    [
      ['handle', handle],
      ['name', name],
      ...links.map((link) => ['link', link] as const),
      ...extra,
    ],
    cookie,
  )
const errorUnder = (body: string, field: string) =>
  new RegExp(`aria-invalid="true" aria-describedby="${field}-error`).test(body)

describe('making a community', () => {
  test('F30-AC9: Given a signed-in person, When they make a community, Then they go to its page and run it', async () => {
    const response = await make('kanagawapm', [
      'https://kanagawapm.connpass.com/',
    ])
    expect(response.status).toBe(303)
    expect(response.headers.get('Location')).toBe('/@kanagawapm')
    const [community] = await orm.select().from(communities)
    expect(community).toMatchObject({ name: 'Kanagawa.pm' })
    expect(await orm.select().from(communityAdmins)).toEqual([
      {
        community_id: community!.id,
        user_id: OWNER_ID,
        added_at: expect.any(Number),
      },
    ])
    const page = await open('/@kanagawapm', owner)
    expect(page.status).toBe(200)
    expect(await flat(page)).toContain('href="/@kanagawapm/edit"')
  })

  test('F31-AC17: Given a signed-in person, When they make a community, Then its page says they follow it and its followers tab lists them', async () => {
    await make('kanagawapm', ['https://kanagawapm.connpass.com/'])
    const page = await flat(await open('/@kanagawapm', owner))
    expect(page).toContain('aria-label="Kanagawa.pm のフォローを解除する"')
    expect(page).toContain('<span class="state">フォロー中</span')
    const followers = await flat(await open('/@kanagawapm/followers', bob))
    expect(followers).toContain('フォロワー <span class="count">1</span>')
    expect(followers).toContain('href="/@owner"')
  })

  test('F31-AC17: Given a handle a person holds, When a community is made with it, Then no follow is left behind', async () => {
    const refused = await make('bob', ['https://kanagawapm.connpass.com/'])
    expect(refused.status).toBe(409)
    expect(await orm.select().from(communityFollows)).toEqual([])
  })

  test('F30-AC10: Given someone not signed in, When they open the page or send the form, Then they go to sign in and nothing is made', async () => {
    const page = await open('/communities/new')
    expect(page.status).toBe(303)
    expect(page.headers.get('Location')).toBe('/login?to=%2Fcommunities%2Fnew')
    const fromEvent = await open(
      '/communities/new?link=https%3A%2F%2Fkanagawapm.connpass.com%2F',
    )
    expect(fromEvent.headers.get('Location')).toBe(
      `/login?to=${encodeURIComponent('/communities/new?link=https%3A%2F%2Fkanagawapm.connpass.com%2F')}`,
    )
    const sent = await make(
      'kanagawapm',
      ['https://kanagawapm.connpass.com/'],
      [],
      '',
    )
    expect(sent.status).toBe(401)
    expect(await orm.select().from(communities)).toEqual([])
  })

  test('F30-AC10: Given a form sent from another site, When it arrives, Then it is refused', async () => {
    const response = await server.fetch(
      new Request(`${TEST_ORIGIN}/communities/new`, {
        method: 'POST',
        headers: {
          Cookie: owner,
          Origin: 'https://evil.example',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: 'handle=x&name=x&link=https%3A%2F%2Fx.connpass.com%2F',
      }),
      env,
    )
    expect(response.status).toBe(403)
    expect(await orm.select().from(communities)).toEqual([])
  })

  test('F30-AC1: Given a handle a person holds, When a community is made with it, Then the reason shows under the handle', async () => {
    const response = await make('bob', ['https://bob.connpass.com/'])
    expect(response.status).toBe(409)
    const body = await flat(response)
    expect(errorUnder(body, 'community-handle')).toBe(true)
    expect(body).toContain('このハンドルは、すでに使われています。')
    expect(body).toContain('value="https://bob.connpass.com/"')
  })

  test.each([
    ['https://connpass.com/', 'だれでも使うサイトのリンクは入れられません。'],
    [
      'https://kanagawapm.connpass.com/event/1/',
      'グループやサイトのトップの URL',
    ],
    [
      'https://luma.com/kanagawa',
      'Luma は、カレンダーの「iCal で購読」の URL を入れてください。',
    ],
  ])(
    'F30-AC82: F30-AC83: F30-AC39: Given the link %s, When the form is sent, Then the field is marked, the reason shows under it, and what was typed stays',
    async (link, reason) => {
      const response = await make('kanagawapm', ['https://kanagawa.pm/', link])
      expect(response.status).toBe(400)
      const body = await flat(response)
      expect(body).toContain(reason)
      expect(body).toContain(
        'aria-invalid="true" aria-describedby="community-link-1-error"',
      )
      expect(body).not.toContain('aria-describedby="community-link-0-error"')
      expect(body).toContain(`value="${link}"`)
      expect(body).toContain('value="kanagawapm"')
      expect(await orm.select().from(communities)).toEqual([])
    },
  )

  test('F30-AC13: Given a link another community holds, When the form is sent, Then the field says which community uses it, linking to it, and nothing is made', async () => {
    await seedCommunity(db, {
      id: 9,
      handle: 'hono',
      links: ['https://hono.connpass.com/'],
    })
    const response = await make('kanagawapm', [
      'https://kanagawapm.connpass.com/',
      'https://hono.connpass.com/',
    ])
    expect(response.status).toBe(409)
    const body = await flat(response)
    expect(body).toMatch(
      /このリンクは <a href="\/@hono">slide.community\/@hono<\/a> がすでに使っています。/,
    )
    expect(body).toContain('aria-describedby="community-link-1-error"')
    expect(
      await orm.select().from(handles).where(eq(handles.handle, 'kanagawapm')),
    ).toEqual([])
  })

  test('F30-AC17: Given eleven links, When the form is sent, Then it is refused with the reason', async () => {
    const links = Array.from(
      { length: 11 },
      (_, i) => `https://g${i}.connpass.com/`,
    )
    const response = await make('kanagawapm', links)
    expect(response.status).toBe(400)
    expect(await flat(response)).toContain('紐づけ用リンクは 10 個までです。')
    expect(await orm.select().from(communities)).toEqual([])
  })

  test('F30-AC39: Given the form, When "add a link" and "remove" are pressed, Then rows are added and removed up to ten, what was typed kept, nothing made', async () => {
    const added = await flat(
      await make('kanagawapm', ['https://a.connpass.com/'], [['add', 'link']]),
    )
    expect(added.match(/name="link"/g)).toHaveLength(2)
    expect(added).toContain('value="https://a.connpass.com/"')
    const removed = await flat(
      await make(
        'kanagawapm',
        ['https://a.connpass.com/', 'https://b.connpass.com/'],
        [['remove', '0']],
      ),
    )
    expect(removed.match(/name="link"/g)).toHaveLength(1)
    expect(removed).toContain('value="https://b.connpass.com/"')
    const ten = Array.from(
      { length: 10 },
      (_, i) => `https://g${i}.connpass.com/`,
    )
    const full = await flat(await make('kanagawapm', ten, [['add', 'link']]))
    expect(full.match(/name="link"/g)).toHaveLength(10)
    expect(full).not.toContain('name="add"')
    expect(await orm.select().from(communities)).toEqual([])
  })

  test('F30-AC37: Given a name over 50 characters, When the form is sent, Then the reason shows; HTML in a name stays text', async () => {
    const long = await make(
      'kanagawapm',
      ['https://kanagawapm.connpass.com/'],
      [],
      owner,
      'あ'.repeat(51),
    )
    expect(long.status).toBe(400)
    expect(await flat(long)).toContain('名前は 50 文字までです。')
    await make(
      'kanagawapm',
      ['https://kanagawapm.connpass.com/'],
      [],
      owner,
      '<script>x</script>',
    )
    const page = await flat(await open('/@kanagawapm'))
    expect(page).toContain('&lt;script&gt;x&lt;/script&gt;')
    expect(page).not.toContain('<script>x</script>')
  })

  test('F30-AC73: Given the way from a page of links, When the page opens, Then the first link holds the group', async () => {
    const body = await flat(
      await open(
        '/communities/new?link=https%3A%2F%2Fkanagawapm.connpass.com%2F',
        owner,
      ),
    )
    expect(body).toContain('name="link" type="url"')
    expect(body).toMatch(
      /name="link"[^>]*value="https:\/\/kanagawapm.connpass.com\/"/,
    )
  })
})

describe("a community's page", () => {
  const KANAGAWA = 'https://kanagawapm.connpass.com/event/'
  const seedEvents = async () => {
    await seedCommunity(db, {
      id: 5,
      handle: 'kanagawapm',
      name: 'Kanagawa.pm',
      links: ['https://kanagawapm.connpass.com/'],
    })
    // Event 1: eight talks; event 2, newer: one talk by bob.
    for (let i = 0; i < 8; i++) {
      await seedPublic(db, `one-${i}`, 100 + i, `One ${i}`)
      await seedTalkLink(db, {
        deckId: `one-${i}`,
        url: `${KANAGAWA}1/`,
        title: 'Kanagawa.pm #1',
      })
    }
    await seedPublic(db, 'two', 500, 'Two', BOB)
    await seedTalkLink(db, {
      deckId: 'two',
      url: `${KANAGAWA}2/`,
      owner: BOB,
      title: 'Kanagawa.pm #2',
    })
  }

  test('repeat visits give distinct stable card IDs to a slide listed in two meetings', async () => {
    await seedEvents()
    await seedTalkLink(db, {
      deckId: 'one-7',
      url: KANAGAWA + '2/',
      title: 'Kanagawa.pm #2',
    })
    const first = await flat(await open('/@kanagawapm'))
    const ids = [...first.matchAll(/bf-s="(CompactSlideCover_[^"]+)"/gu)].map(
      (match) => match[1],
    )
    expect(ids).toHaveLength(8)
    expect(new Set(ids).size).toBe(8)
    expect(await flat(await open('/@kanagawapm'))).toBe(first)
  })

  test('F30-AC67: Given a community, When its page opens, Then the cover, the head and the tabs "Links", "Slides", "Followers" come in order, and no count stands in the head', async () => {
    await seedEvents()
    const body = await flat(await open('/@kanagawapm'))
    const at = (needle: string) => body.indexOf(needle)
    expect(at('class="cover-pattern"')).toBeGreaterThan(-1)
    expect(at('class="cover-pattern"')).toBeLessThan(
      at('class="community-logo'),
    )
    expect(at('class="community-logo')).toBeLessThan(at('<h1>Kanagawa.pm</h1>'))
    expect(at('<h1>Kanagawa.pm</h1>')).toBeLessThan(at('@kanagawapm</li>'))
    expect(at('@kanagawapm</li>')).toBeLessThan(
      at('kanagawapm.connpass.com</a>'),
    )
    expect(at('kanagawapm.connpass.com</a>')).toBeLessThan(
      at('class="profile-tabs"'),
    )
    const head = body.slice(
      at('class="profile-head'),
      at('class="profile-tabs"'),
    )
    expect(head).not.toMatch(/class="count"/)
    // Its maker follows it from the start (F31-AC17).
    const tabs = (page: string) =>
      [
        ...page
          .slice(page.indexOf('class="profile-tabs"'))
          .matchAll(/>([^<>]+) <span class="count">(\d+)<\/span>/g),
      ].map(([, name, count]) => `${name} ${count}`)
    expect(tabs(body)).toEqual(['リンク 2', 'スライド 9', 'フォロワー 1'])
    expect(tabs(await flat(await open('/@kanagawapm?lang=en')))).toEqual([
      'Links 2',
      'Slides 9',
      'Followers 1',
    ])
    expect(body).not.toMatch(/>イベント </)
    // Not an admin: no way to edit.
    expect(body).not.toContain('/@kanagawapm/edit')
  })

  test('F30-AC68: Given links with talks, When the links tab opens, Then the link whose first talk went public last comes first, each shows its heading to its page of links, six slides and "n more" to that page', async () => {
    await seedEvents()
    const body = await flat(await open('/@kanagawapm'))
    expect(body.indexOf('Kanagawa.pm #2')).toBeLessThan(
      body.indexOf('Kanagawa.pm #1'),
    )
    const one = body.slice(body.indexOf('Kanagawa.pm #1'))
    expect(one.match(/class="deck-card"/g)).toHaveLength(6)
    expect(one).toMatch(
      /<p class="community-event-more"> ?<a href="\/link\/connpass\.com\/event\/1" ?>ほか 2 本<\/a ?> ?<\/p>/,
    )
    // The heading leads to the same page of links (F45).
    expect(body).toMatch(
      /<h2> ?<a href="\/link\/connpass\.com\/event\/1" ?>Kanagawa\.pm #1<\/a>/,
    )
    expect(one.indexOf('One 7')).toBeLessThan(one.indexOf('One 2'))
    expect(one).not.toContain('One 1<')
    expect(body).toMatch(
      /class="deck-grid" aria-label="Kanagawa.pm #1 のスライド"/,
    )
  })

  test('F30-AC68: F45-AC38: Given a link with more slides than its row shows, When "n more" is followed from the links tab, Then the page it leads to lists every slide of the row and the ones the row left out', async () => {
    await seedEvents()
    const body = await flat(await open('/@kanagawapm'))
    const one = body.slice(body.indexOf('Kanagawa.pm #1'))
    const href =
      /<p class="community-event-more"> ?<a href="([^"]+)" ?>ほか (\d+) 本/.exec(
        one,
      )
    expect(href).not.toBeNull()
    const [, path, left] = href!
    const shown = one
      .slice(0, one.indexOf('community-event-more'))
      .match(/class="deck-card"/g)?.length
    const page = await flat(await open(path!))
    expect(gatheringSlides(page)).toHaveLength(shown! + Number(left))
  })

  test('F30-AC68: F45-AC4: F45-AC55: F32-AC22: Given links that are no event in a community, When the links tab opens, Then each is listed like an event, one author alone too, its heading leads to a page headed by the community, and a link left with no slide by a block is not listed', async () => {
    await seedEvents()
    await seedCommunity(db, {
      id: 6,
      handle: 'example',
      name: 'Example',
      links: ['https://example.com/'],
    })
    for (let i = 0; i < 7; i++) {
      await seedPublic(db, `post-${i}`, 600 + i, `Post ${i}`)
      await seedTalkLink(db, {
        deckId: `post-${i}`,
        url: 'https://example.com/post?utm_source=x',
        kind: 'article',
        title: i === 0 ? 'The post' : '',
      })
    }
    await seedPublic(db, 'bobs', 900, 'Bobs', BOB)
    for (const url of ['https://example.com/bob', `${KANAGAWA}9/`])
      await seedTalkLink(db, { deckId: 'bobs', url, owner: BOB, kind: 'other' })
    const headings = (body: string) =>
      [...body.matchAll(/<h2> ?<a href="([^"]*)" ?>([^<]*)<\/a>/g)].map(
        ([, href, name]) => `${href} ${name}`,
      )
    // Whoever looks, signed in or not, an admin or not.
    for (const cookie of ['', bob]) {
      const body = await flat(await open('/@example', cookie))
      expect(headings(body)).toEqual([
        '/link/example.com/bob example.com https://example.com/bob',
        '/link/example.com/post The post',
      ])
      expect(body).toMatch(/リンク <span class="count">2<\/span>/)
      const post = body.slice(body.indexOf('>The post<'))
      expect(post.match(/class="deck-card"/g)).toHaveLength(6)
      expect(post).toMatch(
        /<p class="community-event-more"> ?<a href="\/link\/example\.com\/post" ?>ほか 1 本<\/a ?> ?<\/p>/,
      )
      expect(body).toMatch(/class="deck-grid" aria-label="The post のスライド"/)
    }
    // The page the heading leads to names the community (F45-AC55).
    const page = await open('/link/example.com/post')
    expect(page.status).toBe(200)
    expect(await flat(page)).toContain('href="/@example"')
    // A link of a kind other than event to an event's address is its own
    // entry of the community that holds the group.
    expect(headings(await flat(await open('/@kanagawapm')))).toHaveLength(3)
    await orm.insert(blocks).values({
      blocker_user_id: OWNER_ID,
      blocked_user_id: BOB,
      created_at: 1,
    })
    const blocked = await flat(await open('/@example', owner))
    expect(headings(blocked)).toEqual(['/link/example.com/post The post'])
    expect(blocked).toMatch(/リンク <span class="count">1<\/span>/)
    expect(blocked).toMatch(/スライド <span class="count">7<\/span>/)
  })

  test("F30-AC68: Given a link whose only talk is a draft and a community with no link, When the links tab opens, Then the draft's link is not listed, and the empty tab says so in both languages", async () => {
    await seedEvents()
    await seedDeck(db, 'draft')
    await seedTalkLink(db, {
      deckId: 'draft',
      url: `${KANAGAWA}3/`,
      title: 'Kanagawa.pm #3',
    })
    const body = await flat(await open('/@kanagawapm'))
    expect(body).not.toContain('Kanagawa.pm #3')
    expect(body).toMatch(/リンク <span class="count">2<\/span>/)
    await seedCommunity(db, {
      id: 6,
      handle: 'empty',
      links: ['https://empty.connpass.com/'],
    })
    expect(withoutBfMarks(await flat(await open('/@empty')))).toContain(
      '<p class="empty">まだリンクはありません。</p>',
    )
    expect(withoutBfMarks(await flat(await open('/@empty?lang=en')))).toContain(
      '<p class="empty">No links yet.</p>',
    )
  })

  const countTranslations = () =>
    counting({
      ...env,
      TRANSLATION_LIMITS: {
        uncheckedSentencesAccepted: true,
        monthlyBudgetUnits: 100,
        authorMonthlyBudgetUnits: 100,
        unitsPerMillionChars: 1,
        authorWindowSeconds: 60,
        authorPagesPerWindow: 10,
        maxSentences: 10,
        maxSentenceChars: 100,
        maxTotalChars: 1000,
      },
    } as Env)

  test.each([
    '/@kanagawapm',
    '/link/connpass.com/event/2',
    '/view/slides.example/notes',
  ])(
    'F50-AC149 F50-AC150: Given English covers, When %s opens in Japanese, Then one notice precedes all marked previews with original names and labels',
    async (path) => {
      await seedEvents()
      if (path.startsWith('/view/')) {
        const result = await addExternalTalk(db, {
          communityId: 5,
          meetingUrl: KANAGAWA + '2/',
          url: 'https://slides.example/notes',
          title: 'Notes',
          presenter: '',
          playerUrl: null,
          addedBy: OWNER_ID,
          now: 600,
        })
        expect(result.kind).toBe('added')
      }
      const expected = [['bob', 'two', 'Two']]
      if (path === '/@kanagawapm') {
        for (let i = 7; i >= 2; i--)
          expected.push(['owner', `one-${i}`, `One ${i}`])
      }
      const counted = countTranslations()
      let response: Response
      try {
        response = await server.fetch(
          new Request(TEST_ORIGIN + path, {
            headers: { 'Accept-Language': 'ja' },
          }),
          counted.env,
        )
        const lookups = counted.log.filter(({ sql }) =>
          sql.includes('translation_opt_outs'),
        )
        expect(lookups).toHaveLength(1)
        const ids = lookups[0].params.find(
          (value) => typeof value === 'string' && value.startsWith('['),
        )
        expect(JSON.parse(String(ids))).toHaveLength(expected.length)
      } finally {
        counted.restore()
      }
      expect(response.status).toBe(200)
      const page = parseDocument(await response.text()).children
      const notices = DomUtils.findAll(
        (el) => 'data-viewer-translation' in el.attribs,
        page,
      )
      expect(notices).toHaveLength(1)
      const list = DomUtils.nextElementSibling(notices[0])!
      const cards = DomUtils.findAll(
        (el) => 'data-translation-slug' in el.attribs,
        list.children,
      )
      expect(cards).toHaveLength(expected.length)
      for (const [i, card] of cards.entries()) {
        const [handle, slug, title] = expected[i]
        expect(card.attribs).toMatchObject({
          'data-translation-handle': handle,
          'data-translation-slug': slug,
          'data-translation-hold': '',
        })
        const link = DomUtils.findOne(
          (el) => /^card-cover compact-slide\b/.test(el.attribs.class ?? ''),
          card.children,
        )!
        expect(link.attribs['aria-label']).toBe(title)
        const name = DomUtils.findOne(
          (el) => el.attribs.class === 'deck-cover-name',
          link.children,
        )!
        expect(DomUtils.textContent(name)).toBe(title)
      }
    },
  )

  test('F50-AC144: Given only English titles, When the list opens in English, Then no permission lookup runs', async () => {
    await seedEvents()
    const counted = countTranslations()
    try {
      const response = await server.fetch(
        new Request(TEST_ORIGIN + '/@kanagawapm/slides?lang=en'),
        counted.env,
      )
      expect(response.status).toBe(200)
      expect(await response.text()).toContain('class="deck-card"')
      expect(
        counted.log.filter(({ sql }) => sql.includes('translation_opt_outs')),
      ).toHaveLength(0)
    } finally {
      counted.restore()
    }
  })

  test('F50-AC142 F50-AC145 F50-AC144: Given talks by two authors with different permissions, When the slides tab opens in Japanese, Then both titles stay original and only eligible cards are marked after one lookup', async () => {
    await seedEvents()
    await setTranslationAllowed(db, OWNER_ID, false, 1)
    const counted = countTranslations()
    let response: Response
    try {
      response = await server.fetch(
        new Request(TEST_ORIGIN + '/@kanagawapm/slides?lang=ja'),
        counted.env,
      )
      expect(
        counted.log.filter(({ sql }) => sql.includes('translation_opt_outs')),
      ).toHaveLength(1)
    } finally {
      counted.restore()
    }
    expect(response.status).toBe(200)
    const page = parseDocument(await response.text()).children
    const cards = DomUtils.findAll(
      (el) => el.attribs.class === 'deck-card',
      page,
    )
    expect(cards).toHaveLength(9)
    for (const [i, card] of cards.entries()) {
      const title = i === 0 ? 'Two' : `One ${8 - i}`
      const copies = DomUtils.findAll(
        (el) => ['deck-cover-name', 'deck-name'].includes(el.attribs.class),
        card.children,
      )
      expect(copies.map((el) => DomUtils.textContent(el))).toEqual([
        title,
        title,
      ])
      const marks = Object.entries(card.attribs).filter(([key]) =>
        key.startsWith('data-translation-'),
      )
      expect(Object.fromEntries(marks)).toEqual(
        i === 0
          ? {
              'data-translation-handle': 'bob',
              'data-translation-slug': 'two',
              'data-translation-hold': '',
            }
          : {},
      )
    }
    const notices = DomUtils.findAll(
      (el) => 'data-viewer-translation' in el.attribs,
      page,
    )
    expect(notices).toHaveLength(1)
    expect(DomUtils.nextElementSibling(notices[0])?.attribs.class).toBe(
      'deck-grid deck-grid-4',
    )
  })

  test('F30-AC21: Given talks, When the slides tab opens, Then every public talk comes once, newest first', async () => {
    await seedEvents()
    const body = await flat(await open('/@kanagawapm/slides'))
    expect(body.match(/class="deck-card"/g)).toHaveLength(9)
    expect(body.indexOf('Two')).toBeLessThan(body.indexOf('One 7'))
    expect(body).toContain('aria-current="page">スライド')
  })

  test('F30-AC38: F32-AC22: Given a reader who blocked bob, When they open the community, Then bob’s talk is in neither list nor count; someone else still sees it', async () => {
    await seedEvents()
    await orm.insert(blocks).values({
      blocker_user_id: OWNER_ID,
      blocked_user_id: BOB,
      created_at: 1,
    })
    const events = await flat(await open('/@kanagawapm', owner))
    expect(events).not.toContain('Kanagawa.pm #2')
    expect(events).toMatch(/リンク <span class="count">1<\/span>/)
    const slides = await flat(await open('/@kanagawapm/slides', owner))
    expect(slides).not.toContain('Two')
    expect(slides).toMatch(/スライド <span class="count">8<\/span>/)
    expect(await flat(await open('/@kanagawapm/slides'))).toContain('Two')
  })

  test('Given a reader who muted bob, When they open the community, Then bob’s talk is left out too', async () => {
    await seedEvents()
    await orm
      .insert(mutes)
      .values({ muter_user_id: OWNER_ID, muted_user_id: BOB, created_at: 1 })
    expect(await flat(await open('/@kanagawapm/slides', owner))).not.toContain(
      'Two',
    )
  })

  test('F30-AC22: Given a community, When its page opens twice, Then the cover is the same both times, in its color', async () => {
    await seedEvents()
    const [community] = await orm.select().from(communities)
    const cover = async () =>
      (await flat(await open('/@kanagawapm'))).match(
        /<div class="cover-pattern".*?<\/div>/,
      )?.[0]
    const first = await cover()
    expect(first).toContain(`class="tone-${community!.color}`)
    // F30-AC23: the pattern is one image, named as the cover.
    expect(first).toContain('role="img" aria-label="Kanagawa.pm のカバー画像"')
    expect(first?.match(/<span/g)).toHaveLength(32)
    expect(await cover()).toBe(first)
  })

  test('F30-AC22: Given communities made through the form, When their colors are read, Then each is one of the five', async () => {
    for (let i = 0; i < 6; i++)
      await make(`c${i}`, [`https://c${i}.connpass.com/`])
    const colors = (await orm.select().from(communities)).map(
      (row) => row.color,
    )
    expect(colors).toHaveLength(6)
    for (const color of colors)
      expect(['red', 'orange', 'yellow', 'green', 'navy']).toContain(color)
  })

  test('Given a path under a community that is not one of its pages, When it opens, Then it is not found', async () => {
    await seedEvents()
    expect((await open('/@kanagawapm/some-slide')).status).toBe(404)
    expect((await open('/@kanagawapm/following')).status).toBe(404)
    expect((await open('/@kanagawapm/followers')).status).toBe(200)
  })
})
