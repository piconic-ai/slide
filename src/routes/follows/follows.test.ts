import { SETTINGS_PATHS } from '../../site/settings-list'
import { drizzle } from 'drizzle-orm/d1'
import { parseDocument, DomUtils } from 'htmlparser2'
import { decodeHTML } from 'entities'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { getPlatformProxy } from '../../test-platform'
import server from '../../app/routes'
import { withoutBfMarks } from '../../site/test-bf-marks'
import { viewerAuthorIn, viewerFollowIn } from '../../share/test-viewer-author'
import {
  follows,
  mutes,
  notificationOptOuts,
  notifications,
  suspensions,
} from '../../db/schema'
import { LANG_COOKIE } from '../../site/i18n'
import { applyMigrations } from '../../db/test-migrations'
import {
  INVITED_ID,
  OWNER_ID,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../../publication/test-support'

const platform = await getPlatformProxy<Env>({ persist: false })
const database = platform.env.DB
const db = drizzle(database)
const CAROL_ID = '999'
const env = {
  ...testEnv(platform.env),
} as unknown as Env
const slide = '/@bob/talk/3'
const profile = '/@bob'
const aliceSlide = '/@alice/keynote'
const aliceFollowsBob = { follower: OWNER_ID, followee: INVITED_ID }
const fields = { handle: 'bob', slide }
const releaseBob = '/follows/bob/release'
let alice = ''
let bob = ''
let carol = ''

beforeAll(async () => {
  await applyMigrations(database)
  alice = await signIn(env, 'alice')
  bob = await signIn(env, 'bob', { id: INVITED_ID })
  carol = await signIn(env, 'carol', { id: CAROL_ID })
  for (const cookie of [alice, bob, carol]) expect(cookie).not.toBe('')
  await seedPublic(database, 'talk', 2, 'Bob’s talk', INVITED_ID)
  await seedPublic(database, 'keynote', 1, 'Alice’s keynote', OWNER_ID)
})
beforeEach(async () => {
  await db.batch([
    db.delete(follows),
    db.delete(mutes),
    db.delete(suspensions),
    db.delete(notifications),
    db.delete(notificationOptOuts),
  ])
})
afterAll(() => platform.dispose())

const get = (path: string, cookie = alice) =>
  server.fetch(
    new Request(new URL(path, TEST_ORIGIN), { headers: { Cookie: cookie } }),
    env,
  )

const post = (
  path: string,
  values: Record<string, string>,
  cookie = alice,
  origin = TEST_ORIGIN,
  headers: Record<string, string> = {},
) =>
  server.fetch(
    new Request(new URL(path, TEST_ORIGIN), {
      method: 'POST',
      headers: { Cookie: cookie, Origin: origin, ...headers },
      body: new URLSearchParams(values),
    }),
    env,
  )

const foreignOrigin = 'https://elsewhere.example'
const jsonResponse = { Accept: 'text/html, application/json' }
const postForState = (
  path: string,
  values: Record<string, string>,
  cookie = alice,
  origin = TEST_ORIGIN,
) => post(path, values, cookie, origin, jsonResponse)

const confirmPath = (handle: string, path: string) =>
  `/follows/new?${new URLSearchParams({ handle, slide: path })}`

const pairs = () =>
  db
    .select({
      follower: follows.follower_user_id,
      followee: follows.followee_user_id,
    })
    .from(follows)

const suspend = (userId: string) =>
  db.insert(suspensions).values({
    user_id: userId,
    reason: 'suspended',
    suspended_at: 300,
    suspended_by: 'operator',
  })

function expectRedirect(response: Response, path: string) {
  expect(response.status).toBe(303)
  expect(response.headers.get('Location')).toBe(path)
}

async function expectJson(response: Response, status: number, body: unknown) {
  expect(response.status).toBe(status)
  expect(response.headers.get('Cache-Control')).toBe('no-store')
  expect(response.headers.get('Content-Type')).toContain('application/json')
  expect(await response.json()).toEqual(body)
}

async function pageAt(path: string, cookie = alice) {
  const response = await get(path, cookie)
  expect(response.status).toBe(200)
  return response.text()
}

function submittedForm(html: string, action: string, label: string) {
  const forms = [
    ...html.matchAll(
      /<form\b[^>]*method="post"[^>]*action="([^"]+)"[^>]*>([\s\S]*?)<\/form>/g,
    ),
  ]
  const form = forms.find(([, path]) => path === action)
  expect(form?.[2]).toMatch(
    new RegExp(
      `<button\\b[^>]*>\\s*(?:<span class="state">)?${label}(?:</span\\s*><span class="act">[^<]+</span>)?\\s*</button\\s*>`,
    ),
  )
  const inputs = (form?.[2] ?? '').matchAll(
    /<input\b[^>]*name="([^"]+)"[^>]*value="([^"]*)"[^>]*>/g,
  )
  return {
    action: form?.[1] ?? '',
    buttonName: /<button\b[^>]*\baria-label="([^"]+)"/.exec(
      form?.[2] ?? '',
    )?.[1],
    values: Object.fromEntries(
      [...inputs].map(([, name, value]) => [name, decodeHTML(value)]),
    ),
  }
}

test.each([
  [
    'ja',
    '@bob をフォローする',
    'フォロー',
    'フォローする',
    'フォローを解除する',
  ],
  ['en', 'Follow @bob', 'Follow', 'Follow', 'Unfollow'],
])(
  'F21-AC1, F21-AC72: Given Alice is reading Bob’s slide in %s, When she confirms a follow and then a release on Bob’s face, Then both forms return to that page and the “+” says whether it is on',
  async (lang, label, title, follow, unfollow) => {
    const url = `${slide}?lang=${lang}`
    const original = await get(url)
    expect(original.status).toBe(200)
    const html = await original.text()
    expect(viewerAuthorIn(html)).toContain('@bob')
    expect(original.headers.get('Content-Security-Policy')).toContain(
      "form-action 'none'",
    )
    const link = confirmPath('bob', slide)
    const off = { href: link, label, pressed: 'false', hidden: false }
    expect(viewerFollowIn(html)).toEqual(off)
    const confirm = withoutBfMarks(await pageAt(`${link}&lang=${lang}`))
    expect(confirm).toContain(`<title>${title} - slide.community</title>`)
    if (lang === 'ja')
      expect(confirm).toContain(
        '@bob さんが新しいスライドを公開すると、お知らせに届きます。相手には、あなたがフォローしたことが伝わります。フォローは、自分のプロフィールの「フォロー中」で解除できます。',
      )
    const create = submittedForm(confirm, '/follows', follow)
    expect(create.values).toEqual({ handle: 'bob', slide })
    expect(await pairs()).toEqual([])
    expectRedirect(await post(create.action, create.values), slide)
    expect(await pairs()).toEqual([aliceFollowsBob])

    const followedViewer = await pageAt(url)
    expect(html).toContain('class="end-follow"')
    expect(followedViewer).not.toContain('class="end-follow"')
    expect(viewerFollowIn(followedViewer)).toEqual({ ...off, pressed: 'true' })
    const confirmation = withoutBfMarks(await pageAt(`${link}&lang=${lang}`))
    expect(confirmation).toContain(
      lang === 'ja'
        ? '<title>フォローの解除 - slide.community</title>'
        : '<title>Unfollow - slide.community</title>',
    )
    expect(confirmation).toContain(
      lang === 'ja'
        ? '解除すると、@bob さんが新しいスライドを公開しても、お知らせは届かなくなります。'
        : 'If you unfollow @bob, you’ll stop receiving notifications when they publish new slides.',
    )
    expect(confirmation).not.toContain('action="/follows"')
    const release = submittedForm(confirmation, releaseBob, unfollow)
    expect(release.values.slide).toBe(slide)
    expectRedirect(await post(release.action, release.values), slide)
    expect(await pairs()).toEqual([])
    expect(viewerFollowIn(await pageAt(url))).toEqual(off)
  },
)

const followControl = /(?:href|action)="\/follows["/?]/

test('F21-AC1: Given a reader requests JSON, When she follows twice and releases, Then each response reports her stored state', async () => {
  for (const path of ['/follows', '/follows', releaseBob]) {
    const following = path === '/follows'
    await expectJson(await postForState(path, fields), 200, { following })
    expect(await pairs()).toEqual(following ? [aliceFollowsBob] : [])
  }
})

test.each([
  ['muted', 'bob'],
  ['suspended', 'bob'],
  ['unknown', 'missing'],
  ['self', 'alice'],
])(
  'Given the author is %s, When a reader sends a follow form requesting JSON, Then the state is false and no follow is stored',
  async (reason, handle) => {
    if (reason === 'muted') expectRedirect(await post('/mutes', fields), slide)
    if (reason === 'suspended') await suspend(INVITED_ID)
    await expectJson(await postForState('/follows', { handle, slide }), 200, {
      following: false,
    })
    expect(await pairs()).toEqual([])
  },
)

test.each(['/follows', releaseBob])(
  'Given a signed-out reader, When she posts to %s requesting JSON, Then she gets a sign-in error and nothing is stored',
  async (path) => {
    await expectJson(await postForState(path, fields, ''), 401, {
      error: 'sign_in',
    })
    expect(await pairs()).toEqual([])
  },
)

const storedSettings = () =>
  db.batch([
    db.select().from(follows),
    db.select().from(mutes),
    db.select().from(notifications),
    db.select().from(notificationOptOuts),
  ])

test.each([
  { path: '/follows', values: fields },
  { path: releaseBob, values: fields },
  { path: '/mutes', values: fields },
  { path: '/mutes/bob/release', values: fields },
  {
    path: '/notifications/preferences',
    values: { kind: 'followed', receive: '0' },
  },
])(
  'Given a form route $path, When the POST is not a form or comes from a foreign origin, Then the route refuses it and the stored rows stay unchanged',
  async ({ path, values }) => {
    if (path === releaseBob)
      expectRedirect(await post('/follows', fields), slide)
    if (path === '/mutes/bob/release')
      expectRedirect(await post('/mutes', fields), slide)
    const before = await storedSettings()
    for (const origin of [TEST_ORIGIN, foreignOrigin]) {
      for (const type of ['application/json', 'text/plain']) {
        const response = await server.fetch(
          new Request(new URL(path, TEST_ORIGIN), {
            method: 'POST',
            headers: {
              Cookie: alice,
              Origin: origin,
              'Content-Type': type,
              Accept: origin === TEST_ORIGIN ? 'text/html' : 'application/json',
            },
            body: JSON.stringify(values),
          }),
          env,
        )
        expect(response.status, `${type} from ${origin}`).toBe(415)
        expect(await storedSettings()).toEqual(before)
      }
    }
    const form = new FormData()
    for (const [name, value] of Object.entries(values)) form.set(name, value)
    const sendMultipart = (origin: string) =>
      server.fetch(
        new Request(new URL(path, TEST_ORIGIN), {
          method: 'POST',
          headers: { Cookie: alice, Origin: origin },
          body: form,
        }),
        env,
      )
    expect((await sendMultipart(foreignOrigin)).status).toBe(403)
    expect(await storedSettings()).toEqual(before)
    expect((await sendMultipart(TEST_ORIGIN)).status).toBe(303)
    expect(await storedSettings()).not.toEqual(before)
  },
)

test.each([
  ['ja', 'フォロー', 'フォロー中', 'フォローを解除する'],
  ['en', 'Follow', 'Following', 'Unfollow'],
])(
  'F21-AC7: Given Alice opens Bob’s profile in %s, When she submits the follow and release buttons beside his name, Then each POST returns to his profile with the opposite button',
  async (lang, follow, following, unfollow) => {
    const cookie = `${alice}; ${LANG_COOKIE}=${lang}`
    const heading = async () => {
      const response = await get(profile, cookie)
      expect(response.status).toBe(200)
      const policy = response.headers.get('Content-Security-Policy')
      expect(policy?.match(/\bform-action\b[^;]*/g)).toEqual([
        "form-action 'self'",
      ])
      const page = await response.text()
      expect(page).not.toContain('/follows/new')
      const author =
        /<div class="profile-action">([\s\S]*?)<\/div>/.exec(page)?.[1] ?? ''
      expect(author.match(/<form\b/g)).toHaveLength(1)
      return author
    }
    const create = submittedForm(await heading(), '/follows', follow)
    expect(create.values).toEqual({ handle: 'bob', slide: profile })
    expectRedirect(await post(create.action, create.values, cookie), profile)
    expect(await pairs()).toEqual([aliceFollowsBob])

    const afterFollow = await heading()
    const release = submittedForm(afterFollow, releaseBob, following)
    expect(afterFollow).toContain(`aria-label="${unfollow}"`)
    expect(afterFollow).toContain(`title="${unfollow}"`)
    expect(release.values).toEqual({ slide: profile })
    expectRedirect(await post(release.action, release.values, cookie), profile)
    expect(await pairs()).toEqual([])
    expect(submittedForm(await heading(), '/follows', follow)).toEqual(create)
  },
)

test('F21-AC2: Given Alice opens her own deck and profile, When she tries to follow herself directly, Then no follow control is offered and no follow is stored', async () => {
  expect(await pageAt(aliceSlide)).not.toContain('class="end-follow"')
  for (const path of [aliceSlide, '/@alice'])
    expect(await pageAt(path)).not.toMatch(followControl)
  expect((await get(confirmPath('alice', aliceSlide))).status).toBe(404)
  expectRedirect(
    await post('/follows', { handle: 'alice', slide: aliceSlide }),
    aliceSlide,
  )
  expect(await pairs()).toEqual([])
})

const ownList = '/@alice/following'

test.each([
  ['ja', 'フォロー中', 'まだだれもフォローしていません。'],
  ['en', 'Following', 'Not following anyone yet.'],
])(
  'F21-AC12: Given Alice follows Bob and Carol, When she presses the button on each row of her own following list in %s, Then she returns to the list without that person and leaves their followers',
  async (lang, label, none) => {
    for (const handle of ['bob', 'carol'])
      expectRedirect(await post('/follows', { handle, slide }), slide)
    const url = `${ownList}?lang=${lang}`
    for (const handle of ['bob', 'carol']) {
      expect(await pageAt(`/@${handle}/followers`, '')).toContain(
        'class="person-name" href="/@alice"',
      )
      const form = submittedForm(
        await pageAt(url),
        `/follows/${handle}/release`,
        label,
      )
      expect(form.buttonName).toBe(
        lang === 'ja'
          ? `@${handle} さんのフォローを解除する`
          : `Unfollow @${handle}`,
      )
      expect(form.values).toEqual({ slide: ownList })
      expectRedirect(await post(form.action, form.values), ownList)
      expect(await pageAt(url)).not.toContain(`href="/@${handle}"`)
      expect(await pageAt(`/@${handle}/followers`, '')).not.toContain(
        'href="/@alice"',
      )
    }
    const empty = await pageAt(url)
    expect(empty).toContain(none)
    expect(empty).not.toContain('class="follow-form"')
    expect(await pairs()).toEqual([])
  },
  // Sixteen requests, each a whole page: more than the default 5s when busy.
  20_000,
)

test('F21-AC12: Given Carol reads Alice’s following, which lists Bob and Carol herself, When she follows Bob from his row, Then she returns to the list, his row offers to unfollow, and her own row has no button', async () => {
  for (const handle of ['bob', 'carol'])
    expectRedirect(await post('/follows', { handle, slide }), slide)
  const before = await pageAt(ownList, carol)
  expect(before).not.toContain('/follows/carol/release')
  expect(before).not.toContain('name="handle" value="carol"')
  // The page's first follow button is Alice's own, in the heading.
  const list = (page: string) => page.slice(page.indexOf('class="people-list"'))
  const form = submittedForm(list(before), '/follows', 'フォロー')
  expect(form.values).toEqual({ handle: 'bob', slide: ownList })
  expectRedirect(await post(form.action, form.values, carol), ownList)
  submittedForm(list(await pageAt(ownList, carol)), releaseBob, 'フォロー中')
  // Alice's own follow of Bob is untouched by Carol's.
  expect(await pairs()).toEqual(
    expect.arrayContaining([
      aliceFollowsBob,
      { follower: CAROL_ID, followee: INVITED_ID },
    ]),
  )
})

test('F21-AC12: Given a suspended reader, When they open a following list, Then no row has a button, and a visitor’s rows lead to the prompt, not to a post', async () => {
  expectRedirect(await post('/follows', fields), slide)
  // A visitor is offered the way in, not a button that posts.
  const visitor = await pageAt(ownList, '')
  expect(visitor).not.toContain('<form class="follow-form"')
  expect(visitor).toContain('data-login-prompt="follow"')
  await suspend(CAROL_ID)
  const page = await pageAt(ownList, carol)
  expect(page).toContain('class="person-name" href="/@bob"')
  expect(page).not.toContain('class="follow-form"')
  expect(page).not.toMatch(/<(?:a|template)\b[^>]*data-login-prompt/)
})

test.each(['ja', 'en'])(
  'F21-AC13: Given Alice follows Bob, When she opens the settings in %s, Then no list of the people she follows is there, and the mutes and notifications stay',
  async (lang) => {
    expectRedirect(await post('/follows', fields), slide)
    for (const path of ['/settings', ...Object.values(SETTINGS_PATHS)]) {
      const page = await pageAt(`${path}?lang=${lang}`)
      expect(page).not.toContain('id="following"')
      expect(page).not.toMatch(
        /<h2>(フォローしている人|People you follow)<\/h2>/,
      )
      expect(page).not.toContain('/follows/')
      expect(page).not.toContain('/@bob')
      if (path === '/settings/blocks') expect(page).toContain('id="mutes"')
      if (path === '/settings/notifications')
        expect(page).toContain('id="notifications"')
    }
  },
)

/** The viewers, which show a reader only their own follow of the author. */
async function viewers(cookie: string) {
  return Promise.all(
    [slide, aliceSlide].map(async (path) => {
      const response = await get(path, cookie)
      expect(response.status).toBe(200)
      if (cookie)
        expect(response.headers.get('Cache-Control')).toContain('private')
      const body = await response.text()
      expect(body).not.toMatch(/>\s*フォロー中\s*</)
      if (!cookie) {
        expect(body).not.toMatch(/action="\/follows/)
        expect(body).toContain('data-login-prompt="follow"')
      }
      return body.replace(/bf-s="ViewerLists_[a-z0-9]+"/g, 'bf-s="ViewerLists"')
    }),
  )
}

test('Given Carol and an anonymous reader open both viewers, When Alice follows Bob, Then the viewers look identical to each observer', async () => {
  const before = await Promise.all([viewers(carol), viewers('')])
  expectRedirect(await post('/follows', fields), slide)
  expect(await pairs()).toEqual([aliceFollowsBob])
  expect(await Promise.all([viewers(carol), viewers('')])).toEqual(before)
})

test('Given the session ended on the confirmation page, When the release is submitted, Then sign-in is asked for and the follow stays', async () => {
  expectRedirect(await post('/follows', fields), slide)
  const response = await post(releaseBob, { slide }, '')
  expect(response.status).toBe(401)
  expect(await response.text()).toContain(
    `href="/login?to=${encodeURIComponent(slide)}"`,
  )
  expect(await pairs()).toEqual([aliceFollowsBob])
})

test('F21-AC72, F21-AC69: Given Bob follows Alice, When she opens his slides, Then his “+” is to follow back until she does, and a visitor is not told', async () => {
  expectRedirect(await post('/follows', { handle: 'alice', slide }, bob), slide)
  expect(viewerFollowIn(await pageAt(slide))).toMatchObject({
    label: '@bob をフォローバックする',
    pressed: 'false',
  })
  const visited = viewerFollowIn(await pageAt(slide, ''))
  expect(visited?.label).toBe('@bob をフォローする')
  expectRedirect(await post('/follows', fields), slide)
  expect(viewerFollowIn(await pageAt(slide))).toMatchObject({
    label: '@bob をフォローする',
    pressed: 'true',
  })
})

test('F21-AC5: Given Alice muted Bob, When she visits his profile and deck, Then both hide the follow control, the confirmation explains the mute, and a direct POST stores nothing', async () => {
  expectRedirect(await post('/mutes', fields), slide)
  expect(await pageAt(profile)).not.toMatch(followControl)
  const viewer = await pageAt(slide)
  expect(viewer).toContain('<a class="author-link" href="/@bob">')
  expect(viewerFollowIn(viewer)).toMatchObject({
    pressed: 'false',
    hidden: true,
  })
  const confirm = await pageAt(confirmPath('bob', slide))
  expect(confirm).toContain('設定でミュートを解除してください。')
  expect(confirm).toContain('href="/settings/blocks#mutes"')
  expect(confirm).not.toContain('<form')
  expectRedirect(await post('/follows', fields), slide)
  expect(await pairs()).toEqual([])
})

test.each(['unknown', 'bad_handle', '', 'bob'])(
  'Given the handle %j is unavailable or suspended, When signed-out and signed-in readers request the confirmation, Then both get 404 and a direct POST stores nothing',
  async (handle) => {
    await suspend(INVITED_ID)
    for (const cookie of ['', alice])
      expect((await get(confirmPath(handle, slide), cookie)).status).toBe(404)
    expectRedirect(await post('/follows', { handle, slide }), slide)
    expect(await pairs()).toEqual([])
  },
)

test.each([slide, profile])(
  'Given a signed-out reader at %s, When they open or submit the follow form, Then sign-in points back there and no follow is stored',
  async (path) => {
    for (const response of [
      await get(confirmPath('bob', path), ''),
      await post('/follows', { handle: 'bob', slide: path }, ''),
    ]) {
      expect(response.status).toBe(401)
      const body = await response.text()
      expect(body).toContain(`href="/login?to=${encodeURIComponent(path)}"`)
      expect(body).not.toContain('action="/follows"')
    }
    expect(await pairs()).toEqual([])
  },
)

test('Given a foreign origin or a different reader, When they attempt to change Alice’s follow, Then only Alice’s same-origin request can change her row', async () => {
  expect(
    (await postForState('/follows', fields, alice, foreignOrigin)).status,
  ).toBe(403)
  expect(await pairs()).toEqual([])
  expectRedirect(await post('/follows', fields), slide)
  expect(
    (await postForState(releaseBob, {}, alice, foreignOrigin)).status,
  ).toBe(403)
  expect((await post(releaseBob, {}, '')).status).toBe(401)
  expectRedirect(
    await post(releaseBob, { follower: OWNER_ID }, carol),
    '/my/slides',
  )
  expect(await pairs()).toEqual([aliceFollowsBob])
})

test('Given suspended Alice, When she reads Bob’s pages or sends a follow request, Then both controls are hidden and mutations return the suspension page', async () => {
  await suspend(OWNER_ID)
  for (const path of [profile, slide])
    expect(await pageAt(path)).not.toMatch(followControl)
  for (const response of [
    await get(confirmPath('bob', slide)),
    await post('/follows', fields),
    await post(releaseBob, {}),
    await postForState('/follows', fields),
    await postForState(releaseBob, fields),
  ]) {
    expect(response.status).toBe(403)
    expect(await response.text()).toContain('<h1>アカウントは停止中です</h1>')
  }
  expect(await pairs()).toEqual([])
})

test('Given Alice follows Bob before his suspension, When she releases the hidden followee from a list opened earlier, Then her row is removed and she returns to the list', async () => {
  expectRedirect(await post('/follows', fields), slide)
  await suspend(INVITED_ID)
  expect(await pageAt(ownList)).not.toContain('/@bob')
  expectRedirect(await post(releaseBob, { slide: ownList }), ownList)
  expect(await pairs()).toEqual([])
})

test('Given an external return URL, When Alice submits a follow or release, Then both mutations redirect to the local slide list', async () => {
  const path = '//elsewhere.example'
  expectRedirect(
    await post('/follows', { handle: 'bob', slide: path }),
    '/my/slides',
  )
  expect(await pairs()).toEqual([aliceFollowsBob])
  expectRedirect(await post(releaseBob, { slide: path }), '/my/slides')
  expect(await pairs()).toEqual([])
})

test('F20-AC6: Given Alice confirms a follow, When Bob opens his notifications, Then the notification names Alice and links to her profile', async () => {
  expectRedirect(await post('/follows', fields), slide)
  const list = await pageAt('/notifications', bob)
  const link = /<a\b[^>]*\bhref="\/@alice"[^>]*>([\s\S]*?)<\/a\s*>/.exec(list)
  expect(link?.[1]).toMatch(
    /<b[^>]*>alice<\/b\s*>\s*さんが、あなたをフォローしました\s*</,
  )
})

test.each(['followed', 'followee_published'])(
  'F20-AC7: Given Alice receives %s, When she disables and re-enables it through preferences, Then the change is stored only for that kind and reader',
  async (kind) => {
    const path = '/notifications/preferences'
    expectRedirect(
      await post(path, { kind, receive: '0' }),
      '/settings/notifications',
    )
    expect(await db.select().from(notificationOptOuts)).toEqual([
      { user_id: OWNER_ID, kind },
    ])
    expectRedirect(
      await post(path, { kind, receive: '1' }),
      '/settings/notifications',
    )
    expect(await db.select().from(notificationOptOuts)).toEqual([])
  },
)

const promptLink = /<a\b[^>]*\bdata-login-prompt="follow"[^>]*>/
const promptOf = (page: string) =>
  /<dialog\b[^>]*data-login-prompt-for="follow"[^>]*>[\s\S]*?<\/dialog>/.exec(
    page,
  )?.[0]

test.each([
  [
    'ja',
    'フォロー',
    'フォローするには、ログインしてください',
    'ログインして続ける',
    '閉じる',
  ],
  ['en', 'Follow', 'Sign in to follow', 'Sign in to continue', 'Close'],
])(
  'F21-AC42: Given a visitor who is not signed in, When Bob’s profile opens in %s, Then it shows a follow link that only opens the prompt, and the prompt leads back to the profile',
  async (lang, label, title, next, close) => {
    const page = await pageAt(`${profile}?lang=${lang}`, '')
    const link = promptLink.exec(page)?.[0]
    expect(link).toContain('aria-haspopup="dialog"')
    expect(link).toContain('href="/follows/new?handle=bob&amp;slide=%2F%40bob"')
    expect(page).toMatch(new RegExp(`${link ? '' : ''}>\\s*${label}\\s*</a`))
    expect(page).not.toContain('<form class="follow-form"')
    expect(page).not.toMatch(/action="\/follows/)
    const prompt = promptOf(page)
    expect(prompt).toContain('<dialog')
    expect(prompt).toContain('aria-modal="true"')
    expect(prompt).toContain('aria-labelledby="login-prompt-follow-title"')
    expect(prompt).toContain('id="login-prompt-follow-title"')
    expect(prompt).toContain(title)
    expect(prompt).toContain('href="/login?to=%2F%40bob"')
    expect(prompt).toContain(next)
    expect(prompt).toContain(close)
    expect(await pairs()).toEqual([])
  },
)

test('F21-AC43: Given a visitor on Alice’s followers list, When the page opens, Then the prompt returns to that list', async () => {
  expectRedirect(await post('/follows', fields), slide)
  const page = await pageAt('/@bob/followers', '')
  expect(page).toContain('aria-label="@alice さんをフォローする"')
  expect(promptOf(page)).toContain('href="/login?to=%2F%40bob%2Ffollowers"')
})

test('F21-AC73: Given a visitor, When Bob’s slides open, Then his face has a “+” and a prompt that returns to the slides', async () => {
  const page = await pageAt(slide, '')
  expect(promptLink.exec(page)?.[0]).toContain('class="plus"')
  expect(viewerFollowIn(page)).toMatchObject({
    href: confirmPath('bob', slide),
    label: '@bob をフォローする',
  })
  expect(page).not.toMatch(/<a\b[^>]*data-viewer-relation="follow"/)
  expect(promptOf(page)).toContain('href="/login?to=%2F%40bob%2Ftalk%2F3"')
})

test.each(['a signed-in reader', 'the author', 'a suspended reader'])(
  'F21-AC45: Given %s, When the pages open, Then there is no prompt and no sign-in link',
  async (who) => {
    // The cookies are made in beforeAll, after the cases are listed.
    const cookie =
      who === 'the author' ? bob : who === 'a suspended reader' ? carol : alice
    if (who === 'a suspended reader') await suspend(CAROL_ID)
    for (const target of [profile, slide, '/@bob/following']) {
      const page = await pageAt(target, cookie)
      expect(page).not.toMatch(/<(?:a|template)\b[^>]*data-login-prompt/)
    }
  },
)

test('F21-AC50: Given a visitor posts a follow without any fetch metadata, When it arrives, Then it is refused with the sign-in page and nothing is stored', async () => {
  const response = await post('/follows', fields, '')
  expect(response.status).toBe(401)
  expect(await response.text()).toContain(
    'href="/login?to=%2F%40bob%2Ftalk%2F3"',
  )
  expect(await pairs()).toEqual([])
})

test('F21-AC50: Given a visitor without scripts follows the link, When the confirmation page opens, Then it is the sign-in page with the way back', async () => {
  const response = await get(confirmPath('bob', slide), '')
  expect(response.status).toBe(401)
  expect(await response.text()).toContain(
    'href="/login?to=%2F%40bob%2Ftalk%2F3"',
  )
})

const bobFollowsAlice = () =>
  db.insert(follows).values({
    follower_user_id: INVITED_ID,
    followee_user_id: OWNER_ID,
    created_at: 10,
  })

test('F21-AC68: Given Bob follows Alice, When Alice opens Bob’s profile before and after she follows back, Then it says he follows her and the button reads Follow back, then Following', async () => {
  await bobFollowsAlice()
  const before = await (await get(profile)).text()
  expect(withoutBfMarks(before)).toContain(
    'class="follows-you">フォローされています',
  )
  expect(before).toContain('aria-label="@bob さんをフォローバックする"')
  const form = submittedForm(before, '/follows', 'フォローバック')
  expect(form.values).toEqual({ handle: 'bob', slide: profile })
  expectRedirect(await post(form.action, form.values), profile)
  const after = await (await get(profile)).text()
  expect(withoutBfMarks(after)).toContain(
    'class="follows-you">フォローされています',
  )
  submittedForm(after, releaseBob, 'フォロー中')
})

test('F21-AC68: Given Bob follows Alice and she reads in English, When she opens his profile, Then the mark and the button are in English', async () => {
  await bobFollowsAlice()
  const page = await (await get(profile, `${alice}; ${LANG_COOKIE}=en`)).text()
  expect(withoutBfMarks(page)).toContain('class="follows-you">Follows you')
  expect(page).toContain('aria-label="Follow @bob back"')
})

test('F21-AC69: Given Bob follows Alice only, When Carol, a visitor, or Alice, who muted him, opens his profile, Then none is told he follows Alice, and the button stays Follow', async () => {
  await bobFollowsAlice()
  const carolPage = await (await get(profile, carol)).text()
  expect(carolPage).not.toContain('class="follows-you"')
  expect(carolPage).not.toContain('フォローバック')
  const visitor = await (await get(profile, '')).text()
  expect(visitor).not.toContain('class="follows-you"')
  expect(visitor).not.toContain('フォローバック')
  await db.insert(mutes).values({
    muter_user_id: OWNER_ID,
    muted_user_id: INVITED_ID,
    created_at: 20,
  })
  expect(await (await get(profile)).text()).not.toContain('class="follows-you"')
})

test('F21-AC68: Given Bob and Carol follow Alice and Alice follows Carol, When Alice opens her followers, Then Bob’s row says he follows her with Follow back, and Carol’s says so with Following', async () => {
  await bobFollowsAlice()
  await db.insert(follows).values([
    { follower_user_id: CAROL_ID, followee_user_id: OWNER_ID, created_at: 11 },
    { follower_user_id: OWNER_ID, followee_user_id: CAROL_ID, created_at: 12 },
  ])
  const page = await (await get('/@alice/followers')).text()
  const rows = page.slice(page.indexOf('class="people-list"'))
  expect(rows.match(/class="follows-you"/g)).toHaveLength(2)
  submittedForm(rows, '/follows', 'フォローバック')
  submittedForm(rows, '/follows/carol/release', 'フォロー中')
})
