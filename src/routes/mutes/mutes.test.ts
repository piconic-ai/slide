import { SETTINGS_PATHS } from '../../site/settings-list'
import { parseDocument, DomUtils } from 'htmlparser2'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { getPlatformProxy } from '../../test-platform'
import server from '../../app/routes'
import { withoutBfMarks } from '../../site/test-bf-marks'
import { accounts, follows, mutes, suspensions } from '../../db/schema'
import { applyMigrations } from '../../db/test-migrations'
import { viewerFollowIn } from '../../share/test-viewer-author'
import {
  INVITED_ID,
  OWNER_ID,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
  withInvited,
} from '../../publication/test-support'

const platform = await getPlatformProxy<Env>({ persist: false })
const database = platform.env.DB
const db = drizzle(database)
const env = withInvited(testEnv(platform.env))
const slide = '/@bob/talk'
const aliceSlide = '/@alice/keynote'
const carolId = '999'
let alice = ''
let bob = ''

beforeAll(async () => {
  await applyMigrations(database)
  alice = await signIn(env, 'alice')
  bob = await signIn(env, 'bob', { id: INVITED_ID })
  expect(alice).not.toBe('')
  expect(bob).not.toBe('')
  await db.insert(accounts).values({
    user_id: carolId,
    handle: 'carol',
    created_at: 1,
  })
  await seedPublic(database, 'talk', 2, 'Bob’s talk', INVITED_ID)
  await seedPublic(database, 'keynote', 1, 'Alice’s keynote', OWNER_ID)
})
beforeEach(async () => {
  await db.batch([db.delete(mutes), db.delete(follows), db.delete(suspensions)])
})
afterAll(() => platform.dispose())

const get = (path: string, cookie = alice) =>
  server.fetch(
    new Request(new URL(path, TEST_ORIGIN), { headers: { Cookie: cookie } }),
    env,
  )

const post = (
  path: string,
  fields: Record<string, string>,
  cookie = alice,
  origin: string | null = TEST_ORIGIN,
  headers: Record<string, string> = {},
) =>
  server.fetch(
    new Request(new URL(path, TEST_ORIGIN), {
      method: 'POST',
      headers: {
        Cookie: cookie,
        ...headers,
        ...(origin === null ? {} : { Origin: origin }),
      },
      body: new URLSearchParams(fields),
    }),
    env,
  )

const jsonResponse = { Accept: 'text/html, application/json' }
const postForState = (
  path: string,
  fields: Record<string, string>,
  cookie = alice,
  origin = TEST_ORIGIN,
) => post(path, fields, cookie, origin, jsonResponse)

async function expectJson(response: Response, status: number, body: unknown) {
  expect(response.status).toBe(status)
  expect(response.headers.get('Content-Type')).toContain('application/json')
  expect(response.headers.get('Cache-Control')).toBe('no-store')
  expect(await response.json()).toEqual(body)
}

const newMute = (handle: string, path: string) =>
  `/mutes/new?${new URLSearchParams({ handle, slide: path })}`

const pairs = () =>
  db
    .select({ muter: mutes.muter_user_id, muted: mutes.muted_user_id })
    .from(mutes)

const aliceMutedBob = { muter: OWNER_ID, muted: INVITED_ID }

function menuOf(html: string) {
  const menu =
    /<details class="action-menu more-menu" data-menu(?:="")?(?: bf-s="[^"]*")?>([\s\S]*?)<\/details>/.exec(
      html,
    )?.[1]
  expect(menu).toBeDefined()
  return menu ?? ''
}

function expectRedirect(response: Response, path: string) {
  expect(response.status).toBe(303)
  expect(response.headers.get('Location')).toBe(path)
}

function controlText(menu: string, attribute: string, value: string) {
  const control = DomUtils.findOne(
    (element) => element.attribs[attribute] === value,
    parseDocument(menu).children,
  )
  return control && DomUtils.textContent(control).trim()
}

async function expectRecent(paths: string[]) {
  const recent = await get('/api/public/slides')
  expect(recent.status).toBe(200)
  expect(await recent.json()).toEqual(
    paths.map((href) => expect.objectContaining({ href })),
  )
}

test.each([
  [slide, 'ja', 'この作者をミュート', 'ミュート中', '解除'],
  [`${slide}/3`, 'en', 'Mute this author', 'Muted', 'Unmute'],
])(
  'F19-AC1: Given Alice is reading %s, When she mutes Bob from the menu, Then she returns to that slide with a muted status and his deck leaves her recent list',
  async (path, lang, action, status, release) => {
    const url = `${path}?lang=${lang}`
    const viewer = await get(url)
    expect(viewer.status).toBe(200)
    expect(
      viewer.headers.get('Content-Security-Policy')?.split('; '),
    ).toContain("form-action 'none'")
    const menu = menuOf(await viewer.text())
    expect(controlText(menu, 'data-viewer-relation', 'mute')).toBe(action)
    const mute = /<a\b[^>]*\bdata-viewer-relation="mute"[^>]*>/.exec(menu)?.[0]
    if (lang === 'ja')
      expect(mute).toContain(
        'title="この作者のスライドが、あなたに表示される一覧から外れます"',
      )
    else expect(mute).toMatch(/\stitle="[^"]*lists[^"]*"/)
    const link = /href="(\/mutes\/new\?[^"]+)"/.exec(menu)?.[1]
    expect(link?.replaceAll('&amp;', '&')).toBe(newMute('bob', path))
    expect(menu.indexOf('/reports/new')).toBeGreaterThanOrEqual(0)
    expect(menu.indexOf('/mutes/new')).toBeGreaterThan(
      menu.indexOf('/reports/new'),
    )

    await expectRecent([slide, aliceSlide])
    expectRedirect(await post('/mutes', { handle: 'bob', slide: path }), path)
    expect(await pairs()).toEqual([aliceMutedBob])
    const page = await (await get(url)).text()
    const updated = menuOf(page)
    expect(controlText(updated, 'data-mute-status', '')).toBe(status)
    expect(updated).toContain('href="/settings/blocks#mutes"')
    expect(updated).toContain(
      lang === 'ja'
        ? 'aria-label="@bob のミュートを解除"'
        : 'aria-label="Unmute @bob"',
    )
    expect(controlText(updated, 'data-viewer-relation', 'mute')).toBe(release)
    expect(updated).not.toMatch(/\shref="\/mutes\/new/)
    expect(viewerFollowIn(page)).toMatchObject({
      pressed: 'false',
      hidden: true,
    })
    await expectRecent([aliceSlide])
  },
)

test('F19-AC9: Given Alice follows Bob, When she mutes him twice and releases with JSON, Then each response reports the stored mute and the follow stays removed', async () => {
  const fields = { handle: 'bob', slide }
  expectRedirect(await post('/follows', fields), slide)
  expect(await db.select().from(follows)).toHaveLength(1)
  for (const path of ['/mutes', '/mutes', '/mutes/bob/release']) {
    const muted = path === '/mutes'
    await expectJson(await postForState(path, fields), 200, {
      muted,
      following: false,
      followsYou: false,
    })
    expect(await pairs()).toEqual(muted ? [aliceMutedBob] : [])
    expect(await db.select().from(follows)).toEqual([])
  }
})

test.each(['/mutes', '/mutes/bob/release'])(
  'Given a mute form at %s, When a JSON client is signed out, cross-origin, or sends a non-form body, Then the request is refused and stored mutes stay unchanged',
  async (path) => {
    const fields = { handle: 'bob', slide }
    if (path.endsWith('/release'))
      expectRedirect(await post('/mutes', fields), slide)
    const before = await pairs()
    await expectJson(await postForState(path, fields, ''), 401, {
      error: 'sign_in',
    })
    expect(
      (await postForState(path, fields, alice, 'https://elsewhere.example'))
        .status,
    ).toBe(403)
    const nonForm = await server.fetch(
      new Request(new URL(path, TEST_ORIGIN), {
        method: 'POST',
        headers: {
          ...jsonResponse,
          Cookie: alice,
          Origin: TEST_ORIGIN,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(fields),
      }),
      env,
    )
    expect(nonForm.status).toBe(415)
    expect(await pairs()).toEqual(before)
  },
)

test.each([
  [
    'ja',
    '@bob をミュートしますか？',
    '一覧',
    'URL',
    '設定で解除',
    'この作者をミュート',
    'スライドに戻る',
  ],
  [
    'en',
    'Mute @bob?',
    'lists',
    'URL',
    'unmute them in settings',
    'Mute this author',
    'Back to the slides',
  ],
])(
  'F19-AC1: Given Alice uses %s, When she opens the mute page, Then it names Bob, explains muting, carries the handle and slide in its form, and links back',
  async (lang, heading, lists, direct, settings, action, back) => {
    const path = `${slide}/3`
    const response = await get(`${newMute('bob', path)}&lang=${lang}`)
    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Security-Policy')).toContain(
      "form-action 'self'",
    )
    const page = withoutBfMarks(await response.text())
    expect(page).toContain(`<h1>${heading}</h1>`)
    const explanation = /<h1>[^<]+<\/h1>\s*<p>([^<]+)<\/p>/.exec(page)?.[1]
    for (const part of [lists, direct, settings])
      expect(explanation).toContain(part)
    const form = /<form method="post" action="\/mutes">([\s\S]*?)<\/form>/.exec(
      page,
    )?.[1]
    expect(form).toContain('type="hidden" name="handle" value="bob"')
    expect(form).toContain(`type="hidden" name="slide" value="${path}"`)
    expect(form).toMatch(new RegExp(`<button\\b[^>]*>${action}</button>`))
    expect(page).toContain(`href="${path}">${back}</a>`)
    expect(await pairs()).toEqual([])
  },
)

test('F19-AC7: Given Alice is on her own deck, When she opens the menu or submits her handle, Then there is no mute item and nothing is stored', async () => {
  const menu = menuOf(await (await get(aliceSlide)).text())
  expect(menu).not.toMatch(/ミュート|\/mutes|\/settings/)
  expect((await get(newMute('alice', aliceSlide))).status).toBe(404)
  await expectJson(
    await postForState('/mutes', { handle: 'alice', slide: aliceSlide }),
    200,
    { muted: false, following: false, followsYou: false },
  )
  expectRedirect(
    await post('/mutes', { handle: 'alice', slide: aliceSlide }),
    aliceSlide,
  )
  expect(await pairs()).toEqual([])
})

test('F19-AC1: Given an anonymous reader, When they visit the viewer and mute page or submit the form, Then the menu’s mute item only opens the prompt, sign-in returns to the slide and nothing is stored', async () => {
  const path = `${slide}/3`
  // The item is shown, as the way in: it posts nothing and leads to sign-in.
  const menu = menuOf(await (await get(path, '')).text())
  expect(menu).toContain('data-login-prompt="mute"')
  expect(menu).not.toMatch(
    /data-viewer-relation="mute"|data-mute-href|\/settings/,
  )
  const response = await get(newMute('bob', path), '')
  expect(response.status).toBe(401)
  const page = await response.text()
  expect(page).toContain(`href="/login?to=${encodeURIComponent(path)}"`)
  expect(page).not.toContain('action="/mutes"')
  const posted = await post('/mutes', { handle: 'bob', slide: path }, '')
  expect(posted.status).toBe(401)
  expect(posted.headers.get('Content-Type')).toContain('text/html')
  expect(await posted.text()).toContain(
    `href="/login?to=${encodeURIComponent(path)}"`,
  )
  expect(await pairs()).toEqual([])
})

test.each(['unknown', 'bad_handle', ''])(
  'F19-AC1: Given the invalid or unknown handle %j, When Alice opens or posts the mute form, Then the page is not found and the POST stores nothing',
  async (handle) => {
    expect((await get(newMute(handle, slide))).status).toBe(404)
    expectRedirect(await post('/mutes', { handle, slide }), slide)
    expect(await pairs()).toEqual([])
  },
)

test('F19-AC1: Given missing form fields, When Alice posts without a handle, Then nothing is stored and the redirect uses the slide if supplied', async () => {
  expectRedirect(await post('/mutes', {}), '/my/slides')
  expectRedirect(await post('/mutes', { slide }), slide)
  expect(await pairs()).toEqual([])
})

test.each([
  undefined,
  'https://elsewhere.example/@bob/talk',
  '//elsewhere.example/@bob/talk',
  '/@bob',
  'settings',
])(
  'F19-AC1: Given a valid author and unusable return path %j, When Alice mutes the author, Then the mute is stored and the redirect stays at /my/slides',
  async (destination) => {
    const fields: Record<string, string> = { handle: 'bob' }
    if (destination !== undefined) fields.slide = destination
    expectRedirect(await post('/mutes', fields), '/my/slides')
    expect(await pairs()).toEqual([aliceMutedBob])
  },
)

test.each([null, 'https://elsewhere.example'])(
  'F19-AC1: Given Origin %j, When Alice posts a mute, Then CSRF refuses the request and nothing is stored',
  async (origin) => {
    const response = await post(
      '/mutes',
      { handle: 'bob', slide },
      alice,
      origin,
    )
    expect(response.status).toBe(403)
    expect(await pairs()).toEqual([])
  },
)

test('F19-AC1: Given a suspended viewer, When she posts a mute, Then she receives the suspension page and nothing is stored', async () => {
  await db.insert(suspensions).values({
    user_id: OWNER_ID,
    reason: 'suspended',
    suspended_at: 300,
    suspended_by: 'operator',
  })
  const fields = { handle: 'bob', slide }
  for (const send of [post, postForState]) {
    const response = await send('/mutes', fields)
    expect(response.status).toBe(403)
    expect(await response.text()).toContain('<h1>アカウントは停止中です</h1>')
  }
  expect(await pairs()).toEqual([])
})

test.each([
  ['ja', 'ミュートしている人', 'ミュートしている人はいません。', '解除'],
  ['en', 'People you muted', 'You haven’t muted anyone.', 'Unmute'],
])(
  'F19-AC5: Given Alice uses %s and has muted Bob and Carol, When she opens settings and releases them, Then their profile links and buttons disappear and Bob’s deck returns',
  async (lang, title, empty, release) => {
    const url = `/settings/blocks?lang=${lang}`
    for (const handle of ['bob', 'carol'])
      expectRedirect(await post('/mutes', { handle, slide }), slide)
    const page = withoutBfMarks(await (await get(url)).text())
    expect(page).toContain(`<h2>${title}</h2>`)
    for (const handle of ['bob', 'carol']) {
      expect(page).toContain(`href="/@${handle}">@${handle}</a>`)
      const form = page.match(
        new RegExp(
          `<form method="post" action="/mutes/${handle}/release">([\\s\\S]*?)</form>`,
        ),
      )?.[1]
      const name =
        lang === 'ja' ? `@${handle} のミュートを解除` : `Unmute @${handle}`
      expect(form).toMatch(
        new RegExp(
          `<button\\b[^>]*type="submit"[^>]*aria-label="${name}"[^>]*>\\s*${release}\\s*</button>`,
        ),
      )
    }
    await expectRecent([aliceSlide])
    expectRedirect(await post('/mutes/bob/release', {}), '/settings/blocks')
    expect(await pairs()).toEqual([{ muter: OWNER_ID, muted: carolId }])
    await expectRecent([slide, aliceSlide])
    expectRedirect(await post('/mutes/carol/release', {}), '/settings/blocks')
    const cleared = await (await get(url)).text()
    expect(cleared).toContain(`<p>${empty}</p>`)
    expect(cleared).not.toContain('/release"')
    expect(await pairs()).toEqual([])
  },
)

test.each([false, true])(
  'F19-AC5: Given Alice muted Carol and Bob’s mute is %s, When Bob releases Carol naming Alice as the muter, Then only Alice’s row remains',
  async (bobMutedCarol) => {
    expectRedirect(await post('/mutes', { handle: 'carol', slide }), slide)
    if (bobMutedCarol)
      expectRedirect(
        await post('/mutes', { handle: 'carol', slide }, bob),
        slide,
      )
    expectRedirect(
      await post('/mutes/carol/release', { muter: OWNER_ID }, bob),
      '/settings/blocks',
    )
    expect(await pairs()).toEqual([{ muter: OWNER_ID, muted: carolId }])
  },
)

test('F19-AC5: Given an existing mute, When a release lacks a matching origin or signed-in owner, Then it is refused and the row stays', async () => {
  expectRedirect(await post('/mutes', { handle: 'bob', slide }), slide)
  expect((await post('/mutes/bob/release', {}, alice, null)).status).toBe(403)
  expectRedirect(await post('/mutes/bob/release', {}, ''), '/settings/blocks')
  expect(await pairs()).toEqual([aliceMutedBob])
})

async function bobsResponses() {
  const paths = [
    slide,
    aliceSlide,
    '/@bob',
    '/settings',
    ...Object.values(SETTINGS_PATHS),
    '/my/slides',
  ]
  return Promise.all(
    paths.map(async (path) => {
      const response = await get(path, bob)
      expect(response.status).toBe(200)
      return {
        path,
        status: response.status,
        headers: Object.fromEntries(response.headers),
        // Instance suffixes are random for each SSR. Compare the complete
        // component props and markup, including every preference value.
        body: (await response.text()).replace(
          /(bf-(?:s|h)="(?:PreferenceSwitch|DropZone|ViewerLists))_[a-z0-9]+(?="|_s[0-9]+")/gu,
          '$1',
        ),
      }
    }),
  )
}

test('F19-AC6: Given Bob can see both viewers, his profile, settings and slides, When Alice mutes him, Then all of Bob’s responses remain identical', async () => {
  const before = await bobsResponses()
  expectRedirect(await post('/mutes', { handle: 'bob', slide }), slide)
  expect(await pairs()).toEqual([aliceMutedBob])
  expect(await bobsResponses()).toEqual(before)
})

test.each([
  ['F19-AC1', 'GET', '/mutes/new'],
  ['F19-AC1', 'POST', '/mutes'],
  ['F19-AC5', 'POST', '/mutes/x/release'],
])(
  '%s: Given a client over its management budget, When it sends %s to %s, Then the request is refused before the mute handler runs',
  async (_, method, path) => {
    const limited = {
      ...env,
      MANAGEMENT_RATE_LIMITER: { limit: async () => ({ success: false }) },
    } as unknown as Env
    const response = await server.fetch(
      new Request(new URL(path, TEST_ORIGIN), {
        method,
        headers: {
          Cookie: alice,
          // A GET is first offered to the static assets, and the local
          // runtime refuses an asset request that carries another origin.
          ...(method === 'POST' ? { Origin: TEST_ORIGIN } : {}),
          'CF-Connecting-IP': '192.0.2.50',
        },
        body:
          method === 'POST'
            ? new URLSearchParams({ handle: 'bob', slide })
            : undefined,
      }),
      limited,
    )
    expect(response.status).toBe(429)
    expect(response.headers.get('Retry-After')).toBe('60')
    expect(await pairs()).toEqual([])
  },
)

test('F17-AC29: Given Carol is suspended, When a reader opens or posts the mute form for her, Then the answer is the one an unknown handle gets and nothing is stored', async () => {
  await db.insert(suspensions).values({
    user_id: carolId,
    reason: 'suspended',
    suspended_at: 300,
    suspended_by: 'operator',
  })
  for (const handle of ['carol', 'unknown']) {
    expect((await get(newMute(handle, slide), '')).status).toBe(404)
    expect((await get(newMute(handle, slide))).status).toBe(404)
    expectRedirect(await post('/mutes', { handle, slide }), slide)
    await expectJson(await postForState('/mutes', { handle, slide }), 200, {
      muted: false,
      following: false,
      followsYou: false,
    })
  }
  expect(await pairs()).toEqual([])
})

test('F19-AC1: Given a suspended viewer, When she opens another author’s slide, Then the menu offers no mute item', async () => {
  await db.insert(suspensions).values({
    user_id: OWNER_ID,
    reason: 'suspended',
    suspended_at: 300,
    suspended_by: 'operator',
  })
  expect(menuOf(await (await get(slide)).text())).not.toMatch(
    /ミュート|\/mutes/,
  )
})

test('F19-AC10: Given Alice muted Bob in one tab and released and followed him again elsewhere, When the stale tab releases with JSON, Then the answer reports the stored follow', async () => {
  const fields = { handle: 'bob', slide }
  expectRedirect(await post('/mutes', fields), slide)
  expectRedirect(await post('/mutes/bob/release', {}), '/settings/blocks')
  expectRedirect(await post('/follows', fields), slide)
  await expectJson(await postForState('/mutes/bob/release', fields), 200, {
    muted: false,
    following: true,
    followsYou: false,
  })
})

test('F21-AC69: Given Bob follows Alice, When she releases his mute with JSON, Then she is told that he follows her, and not while he is muted', async () => {
  const fields = { handle: 'bob', slide }
  const told = async (path: string, muted: boolean) =>
    expectJson(await postForState(path, fields), 200, {
      muted,
      following: false,
      followsYou: !muted,
    })
  await told('/mutes', true)
  await db.insert(follows).values({
    follower_user_id: INVITED_ID,
    followee_user_id: OWNER_ID,
    created_at: 1,
  })
  await told('/mutes', true)
  await told('/mutes/bob/release', false)
})

const promptTemplate = (page: string, kind: string) =>
  new RegExp(`<dialog[^>]*data-login-prompt-for="${kind}"`).test(page)

test.each(['ja', 'en'])(
  'F03-AC90: Given a visitor, When Bob’s slides open in %s, Then the menu’s mute item opens the mute prompt, which returns to the slides, and no form posts',
  async (lang) => {
    const page = await (await get(`${slide}?lang=${lang}`, '')).text()
    const item = /<a\b[^>]*data-login-prompt="mute"[^>]*>/.exec(page)?.[0]
    expect(item).toContain('aria-haspopup="dialog"')
    expect(item).toContain(
      'href="/mutes/new?handle=bob&amp;slide=%2F%40bob%2Ftalk"',
    )
    expect(promptTemplate(page, 'mute')).toBe(true)
    expect(page).toContain(
      lang === 'ja'
        ? 'ミュートするには、ログインしてください'
        : 'Sign in to mute',
    )
    expect(page).toContain('href="/login?to=%2F%40bob%2Ftalk"')
    expect(await pairs()).toEqual([])
  },
)

test('F03-AC90: Given the slides’ author or a signed-in reader, When the slides open, Then there is no prompt', async () => {
  for (const cookie of [bob, alice]) {
    const page = await (await get(slide, cookie)).text()
    expect(page).not.toMatch(/<(?:a|template)\b[^>]*data-login-prompt/)
  }
})

test.each(['ja', 'en'])(
  'F03-AC91: Given a visitor, When the report item is read in %s, Then it opens the report prompt, and without scripts it still leads to the sign-in page',
  async (lang) => {
    const page = await (await get(`${slide}?lang=${lang}`, '')).text()
    const item = /<a\b[^>]*data-login-prompt="report"[^>]*>/.exec(page)?.[0]
    expect(item).toContain('href="/reports/new?slide=%2F%40bob%2Ftalk"')
    expect(promptTemplate(page, 'report')).toBe(true)
    expect(page).toContain(
      lang === 'ja'
        ? '通報するには、ログインしてください'
        : 'Sign in to report',
    )
    const plain = await get('/reports/new?slide=%2F%40bob%2Ftalk', '')
    expect(plain.status).toBe(401)
  },
)
