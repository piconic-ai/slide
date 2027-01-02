import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { accounts, citations, handles } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { atAddress } from '../site/test-address'
import { viewerAuthorIn } from './test-viewer-author'
import { coloursOf } from '../decks/slide-colours'
import { HANDLE_HOLD_SECONDS } from '../handles/hold'
import { renameHandle, takeHandle } from '../handles/store'
import {
  OWNER_ID,
  resetTables,
  seedDeck,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
  withInvited,
} from '../publication/test-support'
import type { Handle } from './handle'

const platform = await getPlatformProxy<Env>({ persist: false })
const database = platform.env.DB
const db = drizzle(database)
const env = withInvited({
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env)

const get = (path: string) =>
  server.fetch(new Request(new URL(path, TEST_ORIGIN)), env)
const h = (text: string) => text as Handle
const person = { kind: 'person', id: OWNER_ID } as const
const now = () => Math.floor(Date.now() / 1000)

let deployment = ''

beforeAll(() => applyMigrations(database))
beforeEach(async () => {
  await resetTables(database)
  await signIn(env, 'alice')
  deployment = await seedPublic(
    database,
    'alice-talk',
    100,
    'Alice talk',
    OWNER_ID,
    'talk',
  )
})
afterAll(() => platform.dispose())

test.each(['/@alice', '/@alice/talk', '/@alice/followers', '/@alice/cited'])(
  'F30-AC6: Given a person of the second scope, When %s is opened after the shared handles, Then it opens their page as before',
  async (path) => {
    const response = await get(path)
    expect(response.status).toBe(200)
    expect(await response.text()).toContain('alice')
  },
)

test.each(['/@hono', '/@hono/edit', '/@hono/talk'])(
  'F30-AC6: Given a community holds a handle, When %s is opened, Then the community’s place answers and no person’s page is shown',
  async (path) => {
    await takeHandle(database, {
      handle: h('hono'),
      owner: { kind: 'community', id: 'c-1' },
      now: now(),
      rest: [],
    })
    // Until work C fills the community's pages, its place is the
    // unavailable page.
    expect((await get(path)).status).toBe(404)
  },
)

test.each([
  ['/@alice', '/@alice-new'],
  ['/@ALICE/slides.example/a?x=1', '/@alice-new/slides.example/a?x=1'],
  ['/%40alice/slides.example/a?x=1', '/@alice-new/slides.example/a?x=1'],
  ['/@alice/talk', '/@alice-new/talk'],
  ['/@alice/talk/2?lang=en', '/@alice-new/talk/2?lang=en'],
  ['/@alice/following', '/@alice-new/following'],
  ['/@ALICE/talk', '/@alice/talk'],
])(
  'F30-AC7: Given an operator changed alice to alice-new, When %s is opened, Then it moves to %s with 301',
  async (path, location) => {
    expect(
      await renameHandle(database, {
        owner: person,
        to: h('alice-new'),
        now: now(),
      }),
    ).toBe('renamed')
    const response = await get(path)
    expect(response.status).toBe(301)
    expect(response.headers.get('location')).toBe(location)
  },
)

test('F30-AC7: Given an operator changed a handle, When the new URL is opened, Then the same person’s page and slide open, and the old handle is held for 90 days', async () => {
  const at = now()
  expect(
    await renameHandle(database, {
      owner: person,
      to: h('alice-new'),
      now: at,
    }),
  ).toBe('renamed')
  expect((await get('/@alice-new')).status).toBe(200)
  expect((await get('/@alice-new/talk')).status).toBe(200)
  expect(await db.select({ handle: accounts.handle }).from(accounts)).toEqual([
    { handle: 'alice-new' },
  ])
  const takeOld = (when: number) =>
    takeHandle(database, {
      handle: h('alice'),
      owner: { kind: 'community', id: 'c-1' },
      now: when,
      rest: [],
    })
  expect(await takeOld(at + HANDLE_HOLD_SECONDS - 1)).toBe('held')
  expect(await takeOld(at + HANDLE_HOLD_SECONDS)).toBe('claimed')
  // Once someone holds the old handle again, it opens their page instead.
  expect((await get('/@alice')).status).toBe(404)
})

test('F30-AC7: Given an operator changed a handle twice, When the first handle is opened, Then it moves to the latest in one step', async () => {
  await renameHandle(database, { owner: person, to: h('second'), now: now() })
  await renameHandle(database, { owner: person, to: h('third'), now: now() })
  const response = await get('/@alice/talk')
  expect(response.headers.get('location')).toBe('/@third/talk')
})

test('F30-AC7: Given a handle someone holds or that is held, When an operator changes another handle to it, Then nothing changes', async () => {
  await takeHandle(database, {
    handle: h('hono'),
    owner: { kind: 'community', id: 'c-1' },
    now: now(),
    rest: [],
  })
  expect(
    await renameHandle(database, { owner: person, to: h('hono'), now: now() }),
  ).toBe('taken')
  expect(
    await renameHandle(database, { owner: person, to: h('alice'), now: now() }),
  ).toBe('taken')
  await renameHandle(database, { owner: person, to: h('mid'), now: now() })
  // `alice` is now held: changing back to it waits the 90 days too.
  expect(
    await renameHandle(database, { owner: person, to: h('alice'), now: now() }),
  ).toBe('held')
  expect(
    await renameHandle(database, {
      owner: { kind: 'community', id: 'nobody' },
      to: h('free'),
      now: now(),
    }),
  ).toBe('no_handle')
  expect((await get('/@mid/talk')).status).toBe(200)
})

test('F30-AC7: Given a slide cites alice’s slide, When an operator changes alice’s handle, Then the citation follows her', async () => {
  await db.insert(citations).values({
    deployment_id: deployment,
    target_handle: 'alice',
    target_slug: 'talk',
  })
  await renameHandle(database, {
    owner: person,
    to: h('alice-new'),
    now: now(),
  })
  expect(
    await db.select({ handle: citations.target_handle }).from(citations),
  ).toEqual([{ handle: 'alice-new' }])
})

test('Given a handle nobody ever held, When it is opened, Then it is the unavailable page, not a redirect', async () => {
  expect(await db.$count(handles)).toBe(1)
  expect((await get('/@nobody')).status).toBe(404)
})

test('F47-AC10, F47-AC11, F47-AC12, F47-AC13, F47-AC15, F47-AC46, F47-AC65: Given a registered document, When its publication changes, Then both reader addresses follow that state, and its page has its author and all three marks', async () => {
  const cookie = await signIn(env, 'alice')
  const act = (action: string, revision: number) =>
    server.fetch(
      new Request(TEST_ORIGIN + '/my/slides/external-keynote/publication', {
        method: 'POST',
        headers: {
          Cookie: cookie,
          Origin: TEST_ORIGIN,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          action,
          expectedRevision: String(revision),
        }),
      }),
      env,
    )
  const canonical = '/@alice/slides.example/keynote'
  const legacy = '/view/slides.example/keynote'
  await seedDeck(database, 'external-id', OWNER_ID, 'external-keynote')
  await database
    .prepare(
      'INSERT INTO external_slides (deck_id, source_url, normalized_url, title, frame_refusal) VALUES (?, ?, ?, ?, ?)',
    )
    .bind(
      'external-id',
      'http://www.slides.example/keynote/',
      'https://slides.example/keynote',
      'My keynote',
      'x-frame-options',
    )
    .run()
  expect((await get(canonical)).status).toBe(404)
  expect((await get(legacy)).status).toBe(404)
  const publish = await act('publish_external', 0)
  expect(publish.headers.get('location')).toBe(
    '/my/slides/external-keynote?result=applied',
  )
  const visible = await get(canonical)
  expect(visible.status).toBe(200)
  const body = await visible.text()
  expect(body).toContain('My keynote')
  expect(body).toContain('http://www.slides.example/keynote/')
  expect(body).toContain('埋め込めません')
  expect(body).not.toContain('<iframe')
  const author = viewerAuthorIn(body)
  for (const part of ['href="/@alice"', 'share-menu', 'more-menu'])
    expect(author).toContain(part)
  expect(author).not.toContain('sticky-trigger')
  expect(body).toContain('sticky-trigger')
  for (const spelling of [
    '/@alice/http://www.slides.example/keynote/',
    '/@Alice/SLIDES.example/keynote/',
  ]) {
    const redirect = await get(spelling)
    expect(redirect.status).toBe(301)
    expect(redirect.headers.get('location')).toBe(canonical)
  }
  // Its author has the way to the editing page first in the menu (F03-AC282).
  const own = viewerAuthorIn(
    await (await openAs(await signIn(env, 'alice'), canonical, 'ja')).text(),
  )
  expect(own.split('more-menu')[1]).toMatch(
    /<div class="menu-items"[^>]*>(?:<!--[^>]*-->)*<a class="viewer-edit" href="\/my\/slides\/external-keynote"/,
  )
  expect(own.match(/viewer-edit/g)).toHaveLength(1)
  expect(author).not.toContain('viewer-edit')
  const redirect = await get(legacy)
  expect(redirect.status).toBe(302)
  expect(redirect.headers.get('location')).toBe(canonical)
  expect((await get('/@other/slides.example/keynote')).status).toBe(404)
  expect((await act('pause_external', 1)).headers.get('location')).toBe(
    '/my/slides/external-keynote?result=applied',
  )
  expect((await act('publish_external', 0)).headers.get('location')).toBe(
    '/my/slides/external-keynote?result=conflict',
  )
  expect((await get(canonical)).status).toBe(404)
  expect((await get(legacy)).status).toBe(404)
})

test('F47-AC10, F47-AC12: Given a document URL with a lang query, When the reader switches language, Then the source query survives and only the explicit switch sets the cookie', async () => {
  await seedDeck(database, 'query-id', OWNER_ID, 'query-deck')
  const key = 'https://slides.example/a?lang=en'
  await database
    .prepare(
      'INSERT INTO external_slides (deck_id, source_url, normalized_url, title, published_at) VALUES (?, ?, ?, ?, ?)',
    )
    .bind('query-id', key, key, 'Query talk', 123)
    .run()
  const path = '/@alice/slides.example/a?lang=en'
  const response = await get(path)
  expect(response.status).toBe(200)
  expect(response.headers.get('Set-Cookie')).toBeNull()
  expect(await response.text()).toContain('<html lang="ja"')
  const change = await get('/view?to=' + encodeURIComponent(path) + '&lang=en')
  expect(change.headers.get('location')).toBe(path)
  expect(change.headers.get('Set-Cookie')).toContain('en')
})

test('F47-AC12: Given two authors with overlapping source spellings, When opening an alias under Alice, Then only her registered address supplies the redirect', async () => {
  await signIn(env, 'bob', { id: 'bob-id' })
  for (const [id, owner, key] of [
    ['alice-doc', OWNER_ID, 'https://example.org/a'],
    ['bob-doc', 'bob-id', 'https://www.example.org/a'],
  ] as const) {
    await seedDeck(database, id, owner, id)
    await database
      .prepare(
        'INSERT INTO external_slides (deck_id, source_url, normalized_url, title, published_at) VALUES (?, ?, ?, ?, ?)',
      )
      .bind(id, key, key, id, 10)
      .run()
  }
  const result = await get('/@alice/www.example.org/a')
  expect(result.status).toBe(301)
  expect(result.headers.get('location')).toBe('/@alice/example.org/a')
})

// The status anyone else gets, then the one its author gets at the address.
test.each([
  ['draft', 404, 200],
  ['published', 200, 200],
  ['stopped', 404, 200],
  ['deleted', 404, 404],
  ['hidden', 404, 404],
  ['suspended', 404, 404],
] as const)(
  'F47-AC13, F47-AC46, F47-AC47, F47-AC61: Given a %s external slide no community lists, When anonymous, owner and blocked readers open both addresses, Then its publication controls access, and its author alone opens a draft or stopped one at its address',
  async (state, expected, forAuthor) => {
    const key = 'https://docswell.com/s/test/ABC123-slide'
    const owner = await signIn(env, 'alice')
    const reader = await signIn(env, 'bob', { id: 'reader-id' })
    await seedDeck(database, 'matrix-doc')
    await database
      .prepare(
        'INSERT INTO external_slides (deck_id,source_url,normalized_url,title,published_at) VALUES (?,?,?,?,?)',
      )
      .bind(
        'matrix-doc',
        key,
        key,
        'Matrix slide',
        state === 'draft' || state === 'stopped' ? null : 10,
      )
      .run()
    if (state === 'deleted')
      await database
        .prepare('UPDATE decks SET deleted_at=11 WHERE id=?')
        .bind('matrix-doc')
        .run()
    if (state === 'hidden')
      await database
        .prepare(
          "UPDATE decks SET hidden_at=11,hidden_reason='report',hidden_by='op' WHERE id=?",
        )
        .bind('matrix-doc')
        .run()
    if (state === 'suspended')
      await database
        .prepare(
          "INSERT INTO suspensions (user_id,reason,suspended_at,suspended_by) VALUES (?,'review',11,'op')",
        )
        .bind(OWNER_ID)
        .run()
    await database
      .prepare(
        'INSERT INTO blocks (blocker_user_id,blocked_user_id,created_at) VALUES (?,?,?)',
      )
      .bind('reader-id', OWNER_ID, 11)
      .run()
    await database
      .prepare(
        'INSERT INTO mutes (muter_user_id,muted_user_id,created_at) VALUES (?,?,?)',
      )
      .bind('reader-id', OWNER_ID, 11)
      .run()
    for (const cookie of ['', owner, reader]) {
      for (const [prefix, status] of [
        ['/@alice/', cookie === owner ? forAuthor : expected],
        ['/view/', expected === 200 ? 302 : 404],
      ] as const) {
        const response = await server.fetch(
          new Request(TEST_ORIGIN + prefix + key.slice(8), {
            headers: { Cookie: cookie },
          }),
          env,
        )
        expect(response.status).toBe(status)
      }
    }
  },
)

test.each(['draft', 'stopped'] as const)(
  'F47-AC46: Given a %s external slide and an unpublished uploaded slide, When someone other than the author opens their addresses, Then both get the same response',
  async (state) => {
    const reader = await signIn(env, 'bob', { id: 'reader-id' })
    const key = 'https://docswell.com/s/test/ABC123-closed'
    await seedDeck(database, 'closed-doc', OWNER_ID, 'closed-doc')
    await database
      .prepare(
        'INSERT INTO external_slides (deck_id,source_url,normalized_url,title,published_at) VALUES (?,?,?,?,NULL)',
      )
      .bind('closed-doc', key, key, 'Closed slide')
      .run()
    await seedDeck(database, 'closed-upload', OWNER_ID, 'closed-upload')
    if (state === 'stopped')
      await database
        .prepare('UPDATE decks SET first_published_at=5 WHERE id IN (?,?)')
        .bind('closed-doc', 'closed-upload')
        .run()
    for (const cookie of ['', reader]) {
      const open = (path: string) =>
        server.fetch(
          new Request(TEST_ORIGIN + path, { headers: { Cookie: cookie } }),
          env,
        )
      const external = await open('/@alice/' + key.slice(8))
      const uploaded = await open('/@alice/closed-upload')
      expect(external.status).toBe(404)
      expect(external.status).toBe(uploaded.status)
      const body = await external.text()
      expect(atAddress(body, key.slice(8), 'closed-upload')).toBe(
        await uploaded.text(),
      )
      expect(body).not.toContain('Closed slide')
    }
  },
)

const closedKey = 'https://slides.example/closed'
const closedPath = '/@alice/slides.example/closed'

/** An external slide of alice's that refuses frames, not public. */
async function seedClosed(state: 'draft' | 'paused') {
  await seedDeck(database, 'closed-id', OWNER_ID, 'external-closed')
  await database
    .prepare(
      'INSERT INTO external_slides (deck_id, source_url, normalized_url, title, frame_refusal) VALUES (?, ?, ?, ?, ?)',
    )
    .bind(
      'closed-id',
      'https://www.slides.example/closed',
      closedKey,
      'Closed keynote',
      'x-frame-options',
    )
    .run()
  if (state === 'paused')
    await database
      .prepare('UPDATE decks SET first_published_at=5, revision=2 WHERE id=?')
      .bind('closed-id')
      .run()
}

const openAs = (cookie: string, path: string, lang = 'ja') =>
  server.fetch(
    new Request(new URL(path, TEST_ORIGIN), {
      headers: { Cookie: cookie, 'Accept-Language': lang },
    }),
    env,
  )

/** The band above the slides only their author sees, as the page has it. */
const bandOf = (page: string) =>
  /<div class="viewer-notice" role="status" data-author-band="">[\s\S]*?<\/form><\/div>/.exec(
    page,
  )?.[0] ?? null

/** The band's publication form, as the browser would send it. */
function bandForm(band: string) {
  return {
    action: /<form method="post" action="([^"]+)"/.exec(band)?.[1] ?? '',
    fields: Object.fromEntries(
      [...band.matchAll(/name="(\w+)" value="([^"]*)"/g)].map((m) => [
        m[1] ?? '',
        m[2] ?? '',
      ]),
    ),
  }
}

const post = (cookie: string, action: string, fields: Record<string, string>) =>
  server.fetch(
    new Request(TEST_ORIGIN + action, {
      method: 'POST',
      headers: {
        Cookie: cookie,
        Origin: TEST_ORIGIN,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams(fields),
    }),
    env,
  )

test.each([
  [
    'draft',
    'まだ公開していません。いまはあなただけが見ています。',
    '公開する',
    'Not public yet. Only you can see this now.',
    'Publish',
  ],
  [
    'paused',
    '公開を止めています。いま読者には見えません。',
    'もう一度公開する',
    'Publishing is paused. Readers cannot see this now.',
    'Publish again',
  ],
] as const)(
  'F47-AC61, F03-AC282: Given a %s external slide that refuses frames, When its author opens its address in either language, Then the viewer has the band of an uploaded slide above the source link, and “edit” with their name',
  async (state, ja, jaButton, en, enButton) => {
    const cookie = await signIn(env, 'alice')
    await seedClosed(state)
    for (const [lang, message, button, edit, refused] of [
      ['ja', ja, jaButton, '編集する', 'この資料は埋め込めません。'],
      ['en', en, enButton, 'Edit', 'cannot be embedded'],
    ] as const) {
      const response = await openAs(cookie, closedPath, lang)
      expect(response.status).toBe(200)
      expect(response.headers.get('X-Robots-Tag')).toBe('noindex')
      expect(response.headers.get('Cache-Control')).toContain('no-store')
      expect(response.headers.get('Content-Security-Policy')).toContain(
        "form-action 'self'",
      )
      const page = await response.text()
      const its = coloursOf(closedKey)
      expect(page).toContain(`<body data-colours="${its}">`)
      const band = bandOf(page)
      expect(band).toContain(`<p>${message}</p>`)
      expect(band).toContain(button)
      expect(bandForm(band ?? '')).toEqual({
        action: '/my/slides/external-closed/publication',
        fields: {
          action: 'publish_external',
          expectedRevision: state === 'paused' ? '2' : '0',
          next: 'viewer',
        },
      })
      expect(page.indexOf('data-author-band')).toBeLessThan(
        page.indexOf('class="stage"'),
      )
      // As on an uploaded slide readers cannot open: editing, nothing to share.
      const author = viewerAuthorIn(page)
      expect(author).toContain('href="/@alice"')
      expect(author).toMatch(
        new RegExp(
          `<a class="viewer-edit" href="/my/slides/external-closed"\\s*>${edit}</a`,
        ),
      )
      expect(page).not.toContain('share-menu')
      expect(page).toContain(refused)
      expect(page).toContain('href="https://www.slides.example/closed"')
      expect(page).toContain('Closed keynote')
    }
  },
)

test('F47-AC61: Given the band of a draft external slide, When its author presses publish, Then they come back to the same address, readers can open it and the band is gone', async () => {
  const cookie = await signIn(env, 'alice')
  await seedClosed('draft')
  const { action, fields } = bandForm(
    bandOf(await (await openAs(cookie, closedPath)).text()) ?? '',
  )
  const done = await post(cookie, action, fields)
  expect(done.status).toBe(303)
  expect(done.headers.get('Location')).toBe(closedPath)
  expect((await openAs('', closedPath)).status).toBe(200)
  const after = await (await openAs(cookie, closedPath)).text()
  expect(bandOf(after)).toBeNull()
  // A second press of the same band finds it public and comes back too.
  const again = await post(cookie, action, fields)
  expect(again.headers.get('Location')).toBe(closedPath)
})

test('F47-AC61: Given a band whose revision is old, When its author presses publish, Then nothing is published and the editing page explains', async () => {
  const cookie = await signIn(env, 'alice')
  await seedClosed('paused')
  const done = await post(cookie, '/my/slides/external-closed/publication', {
    action: 'publish_external',
    expectedRevision: '1',
    next: 'viewer',
  })
  expect(done.headers.get('Location')).toBe(
    '/my/slides/external-closed?result=conflict',
  )
  expect((await openAs('', closedPath)).status).toBe(404)
})

test('F47-AC61: Given a draft external slide, When its author opens it by another spelling, Then it moves to its address', async () => {
  const cookie = await signIn(env, 'alice')
  await seedClosed('draft')
  const moved = await openAs(cookie, '/@alice/www.slides.example/closed')
  expect(moved.status).toBe(301)
  expect(moved.headers.get('location')).toBe(closedPath)
})

test('F47-AC61: Given a draft external slide, When its author opens the editing page, Then its preview link opens its own address, and the separate preview page is gone', async () => {
  const cookie = await signIn(env, 'alice')
  await seedClosed('draft')
  const page = await (await openAs(cookie, '/my/slides/external-closed')).text()
  const look = page.slice(
    page.indexOf('data-deck-frame="look"'),
    page.indexOf('class="edit-items"'),
  )
  const link =
    /<a\b[^>]*href="([^"]+)"[^>]*>(?:<!--.*?-->)*見る(?:<!--.*?-->)*<\/a>/.exec(
      look,
    )
  expect(link?.[1]).toBe(TEST_ORIGIN + closedPath)
  expect(page).not.toContain('/my/slides/external-closed/preview')
  expect(
    (await openAs(cookie, '/my/slides/external-closed/preview')).status,
  ).toBe(404)
})

test.each([
  ['draft', 'まだ公開していません', '公開する'],
  ['paused', '公開を止めています', 'もう一度公開する'],
] as const)(
  'F47-AC63: Given a %s external slide, When its author opens the editing page, Then the line of publishing says %s and offers to publish it',
  async (state, says, offers) => {
    const cookie = await signIn(env, 'alice')
    await seedClosed(state)
    const page = await (
      await openAs(cookie, '/my/slides/external-closed')
    ).text()
    const line = page
      .slice(page.indexOf('data-deck-frame="publication"'))
      .split('</section>')[0]!
    expect(line.replace(/<[^>]*>|\s+/g, '')).toMatch(
      new RegExp(says + offers + '$'),
    )
    expect(line).toContain('value="publish_external"')
  },
)

test.each(['hidden', 'suspended', 'deleted'] as const)(
  'F47-AC61: Given a draft external slide that is %s, When its author opens its address, Then it is closed to them too',
  async (state) => {
    const cookie = await signIn(env, 'alice')
    await seedClosed('draft')
    const change = {
      hidden:
        "UPDATE decks SET hidden_at=11,hidden_reason='report',hidden_by='op' WHERE id='closed-id'",
      suspended: `INSERT INTO suspensions (user_id,reason,suspended_at,suspended_by) VALUES ('${OWNER_ID}','review',11,'op')`,
      deleted: "UPDATE decks SET deleted_at=11 WHERE id='closed-id'",
    }[state]
    await database.prepare(change).run()
    expect((await openAs(cookie, closedPath)).status).toBe(404)
  },
)

test('F47-AC61: Given another author registered the same document as a draft, When alice opens it under her handle, Then she is not shown theirs', async () => {
  const cookie = await signIn(env, 'alice')
  await signIn(env, 'bob', { id: 'bob-id' })
  await seedDeck(database, 'bob-doc', 'bob-id', 'bob-doc')
  await database
    .prepare(
      'INSERT INTO external_slides (deck_id, source_url, normalized_url, title) VALUES (?, ?, ?, ?)',
    )
    .bind('bob-doc', closedKey, closedKey, 'Bob draft')
    .run()
  for (const path of [closedPath, '/@bob/slides.example/closed']) {
    const response = await openAs(cookie, path)
    expect(response.status).toBe(404)
    expect(await response.text()).not.toContain('Bob draft')
  }
})

test('F50-AC3 F50-AC315: Given a slide an author registered from another place and translation switched on, When its page is opened in Japanese and in English, Then the page holds no translation mark and no way back to an original language', async () => {
  const bindings = {
    ...env,
    TRANSLATION_LIMITS: {
      uncheckedSentencesAccepted: true,
      monthlyBudgetUnits: 1000,
      authorMonthlyBudgetUnits: 1000,
      unitsPerMillionChars: 100,
      authorWindowSeconds: 3600,
      authorPagesPerWindow: 100,
      maxSentences: 50,
      maxSentenceChars: 200,
      maxTotalChars: 2000,
    },
  } satisfies Env
  const source = 'https://slides.example/keynote'
  await seedDeck(database, 'external-id', OWNER_ID, 'external-keynote')
  await database
    .prepare(
      'INSERT INTO external_slides (deck_id, source_url, normalized_url, title, published_at, frame_refusal) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .bind(
      'external-id',
      source,
      source,
      'External keynote',
      123,
      'x-frame-options',
    )
    .run()
  const hosted = await server.fetch(
    new Request(TEST_ORIGIN + '/@alice/talk'),
    bindings,
  )
  expect(await hosted.text()).toContain('data-translation-mark')
  const path = '/@alice/slides.example/keynote'
  for (const lang of ['ja', 'en']) {
    const change = await server.fetch(
      new Request(
        TEST_ORIGIN + '/view?to=' + encodeURIComponent(path) + '&lang=' + lang,
      ),
      bindings,
    )
    expect(change.headers.get('Location')).toBe(path)
    const cookie = change.headers.get('Set-Cookie')?.split(';')[0]
    if (!cookie) throw new Error('Missing language cookie')
    const response = await server.fetch(
      new Request(TEST_ORIGIN + path, { headers: { Cookie: cookie } }),
      bindings,
    )
    expect(response.status).toBe(200)
    const html = await response.text()
    expect(html).toContain(`<html lang="${lang}"`)
    expect(html).toContain('External keynote')
    // The switch in the header is for what stands around the slides (F50-AC302).
    const [, main] = html.split('<main')
    for (const marker of [
      'data-translation-mark',
      '英語から自動翻訳',
      '自動翻訳',
      '原文を表示',
      'Auto-translated from Japanese',
      'Automatic translation',
      'Show original',
    ]) {
      expect(main).not.toContain(marker)
    }
    // And nothing is there for it to turn back, so it is not seen.
    expect(main).not.toMatch(
      /data-own-words|data-title-translated|data-cover="[^>]*\/(?:ja|en)\//,
    )
  }
})
