import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { DomUtils, parseDocument } from 'htmlparser2'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { getPlatformProxy } from '../../test-platform'
import server from '../../app/routes'
import {
  citations,
  communities,
  handles,
  notificationOptOuts,
  notifications,
  profiles,
  suspensions,
} from '../../db/schema'
import { applyMigrations } from '../../db/test-migrations'
import { applyAuthorCommand } from '../../publication/author'
import {
  INVITED_ID,
  OWNER_ID,
  seedDeck,
  seedDeployment,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
  withInvited,
} from '../../publication/test-support'
import { dayFormats } from '../../share/dates'
import { withoutBfMarks } from '../../site/test-bf-marks'

const platform = await getPlatformProxy<Env>({ persist: false })
const database = platform.env.DB
const db = drizzle(database)
const env = withInvited(testEnv(platform.env))
const title = '<script>example</script>'
const original = 'first-talk'
const response = 'in-response'
const citedAt = 86400
const joinedAt = 0

let alice = ''
let bob = ''

beforeAll(async () => {
  await applyMigrations(database)
  alice = await signIn(env, 'alice')
  bob = await signIn(env, 'bob', { id: INVITED_ID })
  expect(alice).not.toBe('')
  expect(bob).not.toBe('')
  await seedPublic(database, original, 1, 'Original')
  await seedPublic(database, response, 2, title, INVITED_ID)
})
beforeEach(async () => {
  await db.batch([
    db.delete(notifications),
    db.delete(notificationOptOuts),
    db.delete(suspensions),
  ])
})
afterAll(() => platform.dispose())

const get = (path: string, cookie = alice) =>
  server.fetch(
    new Request(new URL(path, TEST_ORIGIN), { headers: { Cookie: cookie } }),
    env,
  )

async function pageAt(path: string, cookie = alice) {
  const result = await get(path, cookie)
  expect(result.status).toBe(200)
  expect(result.headers.get('Cache-Control')).toContain('no-store')
  return result.text()
}

test.each([
  '/settings',
  '/settings/notifications',
  '/settings/language',
  '/notifications',
])(
  'Given private page %s, When a member or a signed-out visitor opens it, Then its styles are shared and the response is private',
  async (path) => {
    for (const [cookie, status] of [
      [alice, 200],
      ['', 401],
    ] as const) {
      const result = await get(path, cookie)
      expect(result.status).toBe(status)
      expect(result.headers.get('Cache-Control')).toContain('private, no-store')
      const css = result.headers.get('X-Service-Stylesheet')
      expect(css).toMatch(/^\/components\/assets\/app\.[a-f0-9]+\.css$/u)
      const html = await result.text()
      expect(html).toContain(`href="${css}"`)
      const preferenceModules =
        html.match(/<script\b[^>]*src="[^"]*PreferenceSwitch[^"]*"/g) ?? []
      expect(preferenceModules).toHaveLength(
        (path === '/settings/notifications' || path === '/settings/language') &&
          status === 200
          ? 1
          : 0,
      )
    }
  },
)

const postPreference = (
  fields: Record<string, string>,
  cookie = alice,
  origin = TEST_ORIGIN,
  accept = 'text/html',
) =>
  server.fetch(
    new Request(new URL('/notifications/preferences', TEST_ORIGIN), {
      method: 'POST',
      headers: { Cookie: cookie, Origin: origin, Accept: accept },
      body: new URLSearchParams(fields),
    }),
    env,
  )

test('F20-AC7, F20-AC9: Given a JSON response is requested, When applying a preference twice, Then the result belongs to the signed-in user and invalid requests leave it alone', async () => {
  const apply = (cookie: string, receive: string, origin = TEST_ORIGIN) =>
    postPreference(
      { kind: 'followed', receive },
      cookie,
      origin,
      'application/json',
    )
  expect((await apply('', '0')).status).toBe(401)
  expect((await apply(alice, 'bad')).status).toBe(400)
  expect((await apply(alice, '0', 'https://other.example')).status).toBe(403)
  expect(await db.$count(notificationOptOuts)).toBe(0)
  for (let i = 0; i < 2; i++) {
    const changed = await apply(bob, '0')
    expect(changed.headers.get('Cache-Control')).toContain('private, no-store')
    expect(await changed.json()).toEqual({ receive: false })
  }
  expect(await db.select().from(notificationOptOuts)).toEqual([
    { user_id: INVITED_ID, kind: 'followed' },
  ])
})

function expectRedirect(result: Response, path: string) {
  expect(result.status).toBe(303)
  expect(result.headers.get('Location')).toBe(path)
}

// A persisted follow event is enough to exercise the list and count through
// the real management routes.
const joined = (
  recipient = OWNER_ID,
  actor = INVITED_ID,
  readAt: number | null = null,
) =>
  db.insert(notifications).values({
    id: `joined-${recipient}`,
    kind: 'followed',
    recipient_user_id: recipient,
    actor_user_id: actor,
    created_at: joinedAt,
    read_at: readAt,
  })

const cited = (source = response, target = original) =>
  db.insert(notifications).values({
    id: 'citation',
    kind: 'cited',
    recipient_user_id: OWNER_ID,
    actor_user_id: INVITED_ID,
    deck_id: source,
    target_deck_id: target,
    created_at: citedAt,
  })

/**
 * How many notifications the header's bell tells a visitor of. The count
 * left the list of slides for the bell, which every page draws from the
 * session.
 */
async function bellCount(cookie = alice) {
  const result = await get('/api/session', cookie)
  expect(result.status).toBe(200)
  expect(result.headers.get('Cache-Control')).toContain('no-store')
  return ((await result.json()) as { unread?: number }).unread
}

const wordsOf = (node: Parameters<typeof DomUtils.textContent>[0]) =>
  DomUtils.textContent(node).replace(/\s+/g, ' ').trim()

/** The notices of a page, in order: where each leads, and what is told of it. */
const noticesOf = (html: string) =>
  DomUtils.findAll(
    ({ attribs }) => attribs.class === 'notice',
    parseDocument(html).children,
  ).map((row) => {
    const text = DomUtils.findOne(
      ({ attribs }) => attribs.class === 'notice-text',
      row.children,
    )!
    const cover = DomUtils.findOne(
      ({ attribs }) => attribs.class === 'notice-slide',
      row.children,
    )
    const [isNew] = DomUtils.findAll(
      ({ attribs }) => attribs.class === 'notice-new',
      row.children,
    )
    return {
      href: row.attribs.href,
      says: wordsOf(DomUtils.getElementsByTagName('span', text.children)[0]!),
      when: wordsOf(DomUtils.getElementsByTagName('time', text)),
      /** The title of the slides, as it is read out and as their cover says it. */
      slides:
        cover &&
        ['visually-hidden', 'deck-cover-name'].map((name) => {
          const title = DomUtils.findOne(
            ({ attribs }) => attribs.class === name,
            cover.children,
          )
          return title && wordsOf(title)
        }),
      isNew: isNew ? wordsOf(isNew) : null,
    }
  })

const locales = [
  {
    lang: 'ja',
    heading: 'お知らせ',
    empty: 'お知らせはありません。',
    cited: 'bob さんが「Original」を引用しました',
    published: 'bob さんが、新しいスライドを公開しました',
    followed: 'bob さんが、あなたをフォローしました',
    choose: '受け取るものを選ぶ',
    unread: '新着',
  },
  {
    lang: 'en',
    heading: 'Notifications',
    empty: 'No notifications.',
    cited: 'bob cited “Original”',
    published: 'bob published new slides',
    followed: 'bob followed you',
    choose: 'Choose what you receive',
    unread: 'New',
  },
] as const

test.each(locales)(
  'F20-AC1 F20-AC22: Given a citation and an older join, When Alice opens the $lang list, Then each says what happened and when, the newest first, and leads to its slides or its person',
  async (t) => {
    await joined()
    await cited()
    const page = await pageAt(`/notifications?lang=${t.lang}`)
    expect(page).toContain(`<h1>${t.heading}</h1>`)
    const day = (at: number) => dayFormats[t.lang].format(at * 1000)
    expect(noticesOf(page)).toEqual([
      {
        href: `/@bob/${response}`,
        says: t.cited,
        when: day(citedAt),
        slides: [title, title],
        isNew: t.unread,
      },
      {
        href: '/@bob',
        says: t.followed,
        when: day(joinedAt),
        slides: null,
        isNew: t.unread,
      },
    ])
    // Words of others are text, wherever they stand.
    expect(page).not.toContain(title)
    expect(page).toMatch(
      new RegExp(`href="/settings/notifications"[^>]*>\\s*${t.choose}`),
    )
  },
)

test('F20-AC22: Given Bob with a name, a notice of his slides and one of a community, When Alice opens the list, Then his name is told, and his face or the logo of the community stands before it', async () => {
  await db
    .insert(profiles)
    .values({ user_id: INVITED_ID, name: '<i>Bob</i>' })
    .onConflictDoUpdate({
      target: profiles.user_id,
      set: { name: '<i>Bob</i>' },
    })
  await db.insert(communities).values({
    id: 92,
    name: 'Kanagawa.pm',
    color: 'red',
    created_at: 1,
  })
  await db.insert(handles).values({
    handle: 'kanagawapm',
    owner_kind: 'community',
    owner_id: '92',
    created_at: 1,
  })
  try {
    await cited()
    await db.insert(notifications).values({
      id: 'community',
      kind: 'community_published',
      recipient_user_id: OWNER_ID,
      actor_user_id: INVITED_ID,
      deck_id: response,
      community_id: 92,
      created_at: 1,
    })
    const page = await pageAt('/notifications')
    expect(noticesOf(page).map(({ says }) => says)).toEqual([
      '<i>Bob</i> さんが「Original」を引用しました',
      'Kanagawa.pm に、<i>Bob</i> さんのスライドがふえました',
    ])
    expect(page).not.toContain('<i>Bob</i>')
    const faces = withoutBfMarks(page).match(
      /class="(?:person-face|community-logo)[^"]*" aria-hidden="true">[^<]*/g,
    )
    expect(faces).toEqual([
      'class="person-face" aria-hidden="true">&lt;',
      'class="community-logo community-logo-64" aria-hidden="true">K',
    ])
  } finally {
    await db.delete(notifications)
    await db.delete(handles).where(eq(handles.handle, 'kanagawapm'))
    await db.delete(communities)
    await db.delete(profiles).where(eq(profiles.user_id, INVITED_ID))
  }
})

test.each(locales)(
  'F20-AC12: Given a notification and the empty state, When Alice opens the $lang list, Then the page has no link back to the slide management and keeps the preferences link',
  async (t) => {
    await joined()
    const main = (html: string) => /<main[\s\S]*<\/main>/.exec(html)?.[0] ?? ''
    const full = main(await pageAt(`/notifications?lang=${t.lang}`))
    expect(full).toContain('href="/settings/notifications"')
    expect(full).not.toContain('href="/my/slides"')
    expect(full).not.toMatch(/スライドの管理に戻る|Back to your slides/)
    await db.delete(notifications)
    const empty = main(await pageAt(`/notifications?lang=${t.lang}`))
    expect(empty).toContain(t.empty)
    expect(empty).not.toContain('href="/my/slides"')
  },
)

test.each(locales)(
  'Given a followed author published a deck and also followed Alice, When she opens the $lang list, Then both labels link to the corresponding deck or profile',
  async (t) => {
    const fromBob = {
      recipient_user_id: OWNER_ID,
      actor_user_id: INVITED_ID,
      created_at: 1,
    }
    await db.insert(notifications).values([
      {
        ...fromBob,
        id: 'publication',
        kind: 'followee_published',
        deck_id: response,
      },
      { ...fromBob, id: 'follow', kind: 'followed' },
    ])
    const page = await pageAt(`/notifications?lang=${t.lang}`)
    expect(noticesOf(page)).toMatchObject([
      { href: `/@bob/${response}`, says: t.published, slides: [title, title] },
      { href: '/@bob', says: t.followed, slides: null },
    ])
    expect(page).not.toContain(title)
  },
)

test.each([
  {
    lang: 'ja',
    label: 'Kanagawa.pm に、bob さんのスライドがふえました',
  },
  {
    lang: 'en',
    label: 'Kanagawa.pm has new slides by bob',
  },
] as const)(
  'F20-AC20: Given Alice has a community notice, When she reads her bell and opens the $lang list, Then the unread count is one and the line names the community and links to the slide',
  async (t) => {
    await db.insert(communities).values({
      id: 91,
      name: 'Kanagawa.pm',
      color: 'red',
      created_at: 1,
    })
    await db.insert(handles).values({
      handle: 'kanagawapm',
      owner_kind: 'community',
      owner_id: '91',
      created_at: 1,
    })
    try {
      await db.insert(notifications).values({
        id: 'community',
        kind: 'community_published',
        recipient_user_id: OWNER_ID,
        actor_user_id: INVITED_ID,
        deck_id: response,
        community_id: 91,
        created_at: 1,
      })
      expect(await bellCount()).toBe(1)
      const page = await pageAt(`/notifications?lang=${t.lang}`)
      expect(noticesOf(page)).toMatchObject([
        { href: `/@bob/${response}`, says: t.label, slides: [title, title] },
      ])
      expect(await bellCount()).toBe(0)
    } finally {
      await db.delete(notifications)
      await db.delete(handles).where(eq(handles.handle, 'kanagawapm'))
      await db.delete(communities)
    }
  },
)

test.each(locales)(
  'F20-AC1: Given no notifications, When Alice opens the $lang list, Then it shows the empty state',
  async (t) => {
    expect(await pageAt(`/notifications?lang=${t.lang}`)).toContain(t.empty)
  },
)

test('F20-AC1: Given both titles are missing, When Alice opens her list, Then the citation names both slugs and links to the citing deck', async () => {
  await seedDeck(database, 'untitled-original')
  await seedPublic(database, 'untitled-response', 1, null, INVITED_ID)
  await cited('untitled-response', 'untitled-original')
  const page = await pageAt('/notifications?lang=en')
  expect(noticesOf(page)).toMatchObject([
    {
      href: '/@bob/untitled-response',
      says: 'bob cited “untitled-original”',
      slides: ['untitled-response', 'untitled-response'],
    },
  ])
})

test.each(locales)(
  'F20-AC2: Given one unread citation and a read join, When Alice opens the $lang list twice, Then only the first visit marks the citation and the count on her bell clears',
  async (t) => {
    await joined(OWNER_ID, INVITED_ID, 1)
    await cited()
    const list = `/notifications?lang=${t.lang}`
    expect(await bellCount()).toBe(1)
    const news = async () =>
      noticesOf(await pageAt(list)).map(({ href, isNew }) => [href, isNew])
    expect(await news()).toEqual([
      [`/@bob/${response}`, t.unread],
      ['/@bob', null],
    ])
    expect(await bellCount()).toBe(0)
    expect(await news()).toEqual([
      [`/@bob/${response}`, null],
      ['/@bob', null],
    ])
  },
)

async function publishCitation(slug: string) {
  await seedDeck(database, slug, INVITED_ID)
  const deploymentId = await seedDeployment(database, slug)
  await db.insert(citations).values({
    deployment_id: deploymentId,
    target_handle: 'alice',
    target_slug: original,
  })
  const result = await applyAuthorCommand(database, {
    ownerUserId: INVITED_ID,
    deckId: slug,
    expectedRevision: 0,
    command: { kind: 'publish', deploymentId },
    now: citedAt,
  })
  expect(result.kind).toBe('applied')
}

async function preferenceRows(lang: 'ja' | 'en' = 'ja') {
  const settings = await pageAt(`/settings/notifications?lang=${lang}`)
  const section =
    /<section\b[^>]*\bid="notifications"[^>]*>([\s\S]*?)<\/section>/.exec(
      settings,
    )?.[1]
  expect(section).toBeDefined()
  expect(settings).toContain(
    lang === 'ja' ? '<h1>お知らせ</h1>' : '<h1>Notifications</h1>',
  )
  return [...(section ?? '').matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map(
    ([, row]) => row,
  )
}

function expectPreference(
  rows: string[],
  kind: string,
  label: string,
  receive: boolean,
) {
  const row = withoutBfMarks(
    rows.find((item) => item.includes(`value="${kind}"`)) ?? '',
  )
  expect(row).toContain('method="post"')
  expect(row).toContain('action="/notifications/preferences"')
  expect(row).toMatch(/\bname="kind"/)
  expect(row).toMatch(
    new RegExp(`<[^>]*name="receive"[^>]*value="${receive ? '0' : '1'}"`),
  )
  // The switch says whether they are received, and its label which.
  expect(row).toContain(`<label for="receive-${kind}">${label}</label>`)
  expect(row).toMatch(
    new RegExp(
      `<button role="switch" aria-checked="${receive}"[^>]* id="receive-${kind}" type="submit"`,
    ),
  )
}

test('F20-AC7: Given all four kinds are received by default, When Alice turns citations off and back on around two publications, Then only the second citation arrives', async () => {
  const citationLabel = '自分のスライドが引用された'
  const defaults = await preferenceRows()
  expect(defaults).toHaveLength(4)
  expect(defaults.join('')).not.toContain('/help')
  expectPreference(defaults, 'cited', citationLabel, true)
  expectPreference(
    defaults,
    'followee_published',
    'フォローしている人が、スライドを公開した',
    true,
  )
  expectPreference(defaults, 'followed', 'フォローされた', true)
  expectPreference(
    defaults,
    'community_published',
    'フォローしているコミュニティに、新しいスライドが入った',
    true,
  )
  expectRedirect(
    await postPreference({ kind: 'cited', receive: '0' }),
    '/settings/notifications',
  )
  const updated = await preferenceRows()
  expectPreference(updated, 'cited', citationLabel, false)
  expectPreference(updated, 'followed', 'フォローされた', true)
  await publishCitation('skipped')
  expect(await pageAt('/notifications')).toContain('お知らせはありません。')

  expectRedirect(
    await postPreference({ kind: 'cited', receive: '1' }),
    '/settings/notifications',
  )
  expectPreference(await preferenceRows(), 'cited', citationLabel, true)
  await publishCitation('delivered')
  const page = await pageAt('/notifications')
  expect(page).toContain('href="/@bob/delivered"')
  expect(page).not.toContain('/@bob/skipped')
})

test('F20-AC7: Given Alice reads English and receives all four kinds, When she disables follow notifications, Then only that preference changes', async () => {
  expectRedirect(
    await postPreference({ kind: 'followed', receive: '0' }),
    '/settings/notifications',
  )
  const settings = await preferenceRows('en')
  expect(settings).toHaveLength(4)
  expectPreference(settings, 'followed', 'Someone followed you', false)
  expectPreference(settings, 'cited', 'Your slides were cited', true)
  expectPreference(
    settings,
    'followee_published',
    'Someone you follow published slides',
    true,
  )
  expectPreference(
    settings,
    'community_published',
    'New slides in communities you follow',
    true,
  )
  expect(await db.select().from(notificationOptOuts)).toEqual([
    { user_id: OWNER_ID, kind: 'followed' },
  ])
})

test.each([
  { kind: 'unknown', receive: '0' },
  { kind: 'cited', receive: 'yes' },
  { kind: 'followed', receive: '' },
])(
  'Given invalid preference $kind/$receive, When Alice submits it, Then the settings redirect leaves her opt-outs intact',
  async (fields) => {
    expectRedirect(
      await postPreference({ kind: 'followed', receive: '0' }),
      '/settings/notifications',
    )
    expectRedirect(await postPreference(fields), '/settings/notifications')
    expect(await db.select().from(notificationOptOuts)).toEqual([
      { user_id: OWNER_ID, kind: 'followed' },
    ])
  },
)

test('Given a foreign Origin, When Alice submits a preference, Then CSRF rejects it and all kinds are still received', async () => {
  const result = await postPreference(
    { kind: 'cited', receive: '0' },
    alice,
    'https://other.example',
  )
  expect(result.status).toBe(403)
  expect(await db.select().from(notificationOptOuts)).toEqual([])
})

test('F20-AC9: Given Alice has two notifications and Bob has one, When Bob asks his bell’s count and opens his list, Then he sees and marks only his own notification', async () => {
  await joined()
  await cited()
  await joined(INVITED_ID, OWNER_ID)
  expect(await bellCount(bob)).toBe(1)
  const page = await pageAt('/notifications', bob)
  expect(noticesOf(page)).toMatchObject([
    { href: '/@alice', says: 'alice さんが、あなたをフォローしました' },
  ])
  expect(page).not.toContain('href="/@bob"')
  expect(page).not.toContain(`href="/@bob/${response}"`)
  expect(await bellCount(bob)).toBe(0)
  expect(await bellCount()).toBe(2)
})

test('F20-AC9: Given a signed-out visitor and an unread notification for Alice, When the visitor opens the list or posts a preference, Then sign-in is required and Alice’s data is unchanged', async () => {
  await joined()
  const result = await get('/notifications', '')
  expect(result.status).toBe(401)
  const page = await result.text()
  expect(page).toContain('ログイン')
  expect(page).not.toContain('@bob')
  expect(page).not.toContain('使い始めました')
  expectRedirect(
    await postPreference({ kind: 'cited', receive: '0' }, ''),
    '/settings/notifications',
  )
  expect(await db.select().from(notificationOptOuts)).toEqual([])
  expect(await bellCount()).toBe(1)
})

test('Given a suspended owner, When she opens notifications and posts a preference, Then both return the suspension page and leave her data unchanged', async () => {
  await joined()
  await db.insert(suspensions).values({
    user_id: OWNER_ID,
    reason: 'suspended',
    suspended_at: 300,
    suspended_by: 'operator',
  })
  for (const result of [
    await get('/notifications'),
    await postPreference({ kind: 'cited', receive: '0' }),
  ]) {
    expect(result.status).toBe(403)
    expect(await result.text()).toContain('<h1>アカウントは停止中です</h1>')
  }
  expect(
    await db.select({ read: notifications.read_at }).from(notifications),
  ).toEqual([{ read: null }])
  expect(await db.select().from(notificationOptOuts)).toEqual([])
})
