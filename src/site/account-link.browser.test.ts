import { openTestBrowser } from '../test-open-browser'
import { afterAll, beforeAll, expect, test } from 'vitest'
import type { Browser, Locator } from 'playwright'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
import { faceSrcset } from '../profile/face-size'
import { signIn, TEST_ORIGIN, testEnv } from '../publication/test-support'

// The top page is public/index.html from `pnpm build`; CI builds before testing.
const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)
let browser: Browser
beforeAll(async () => {
  await applyMigrations(platform.env.DB)
  browser = await openTestBrowser()
})
afterAll(async () => {
  await browser?.close()
  await platform.dispose()
})

// Other browser tests run at the same time.
const SETTLE = { timeout: 10000 }

const ICON = '.site-header .account summary.avatar'
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
)
const ITEMS = '.site-header .account .menu-items'
const sessionOf = async (cookie: string) =>
  (
    await server.fetch(
      new Request(`${TEST_ORIGIN}/api/session`, { headers: { cookie } }),
      env,
    )
  ).json() as Promise<{ signedIn: boolean }>
/** The first letter of their name as it is drawn, which stands under their picture. */
const letterOf = (icon: Locator) =>
  icon
    .locator('> span')
    .evaluate((face) => getComputedStyle(face, '::before').content)

/**
 * A page of the service, with its requests answered by the Worker. The
 * session cookie is HttpOnly and host-bound, so it is added to each request
 * instead of the browser's jar. `session` answers /api/session in place of
 * the Worker when given; the returned options may be changed between loads.
 * A redirect is not followed: the browser would fetch its target without
 * asking the route. It is kept in `redirects` and answered by an empty page.
 */
async function open(
  path: string,
  options: {
    cookie?: string
    session?: 'waits'
    /** The scripts come after this, but for the one that the page waits for. */
    scripts?: Promise<void>
    picture?: 'fails'
  } = {},
) {
  const redirects: { status: number; location: string | null }[] = []
  const page = await browser.newPage()
  const errors: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (
      url.origin === TEST_ORIGIN &&
      url.pathname.startsWith('/avatars/') &&
      options.picture !== 'fails'
    )
      return route.fulfill({ contentType: 'image/png', body: PIXEL })
    if (url.origin !== TEST_ORIGIN) return route.abort()
    if (
      url.pathname.endsWith('.js') &&
      !url.pathname.includes('/known-account-')
    )
      await options.scripts
    // Left unanswered: what the page shows meanwhile is from the last visit.
    if (options.session === 'waits' && url.pathname === '/api/session') return
    // Miniflare's local proxy refuses an Origin outside its own hostnames.
    const request = route.request()
    const { origin: _origin, ...headers } = await request.allHeaders()
    if (options.cookie) headers.cookie = options.cookie
    // The route sees a request before Chromium adds Sec-Fetch-Site, which
    // is what lets a form post from these no-referrer pages past the CSRF
    // check. Say here what the browser would: the pages load nothing else.
    if (new URL(request.frame().url()).origin === TEST_ORIGIN)
      headers['sec-fetch-site'] = 'same-origin'
    const response = await server.fetch(
      new Request(url, {
        method: request.method(),
        headers,
        body: request.postData(),
        redirect: 'manual',
      }),
      env,
    )
    if (response.status >= 300 && response.status < 400) {
      redirects.push({
        status: response.status,
        location: response.headers.get('Location'),
      })
      return route.fulfill({ status: 200, contentType: 'text/html', body: '' })
    }
    await route.fulfill({
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: Buffer.from(await response.arrayBuffer()),
    })
  })
  await page.goto(`${TEST_ORIGIN}${path}`, {
    waitUntil: options.scripts ? 'commit' : 'load',
  })
  return { page, errors, options, redirects }
}

test.each([
  ['/', '/login?to=top'],
  ['/help', '/login'],
  ['/terms', '/login'],
])(
  'F54-AC1 F28-AC31 F30-AC63: Given a visitor who is not signed in, When %s opens, Then the header’s way in leads to the login page, with the page to come back to where one is accepted, the communities run are not shown, and the page allows the request',
  async (path, href) => {
    const { page, errors } = await open(path)
    const link = page.locator('.site-header .account .sign-in')
    await link.waitFor(SETTLE)
    expect(await link.textContent()).toBe('ログイン')
    expect(await link.getAttribute('href')).toBe(href)
    expect(
      await page.locator('.site-header a[href^="/communities/"]').count(),
    ).toBe(0)
    // The menu is in every page, but shown to who is signed in alone.
    for (const part of [ICON, '.site-header .bell'])
      expect(await page.locator(part).isVisible()).toBe(false)
    expect(errors).toEqual([])
    await page.close()
  },
)

test('Given the page to upload, when the header and the frame initialize, then both use the same session request', async () => {
  const { page } = await open('/upload')
  try {
    await expect
      .poll(() => page.locator('.account .sign-in').count(), SETTLE)
      .toBe(1)
    await expect
      .poll(() => page.locator('[data-drop-choose]').isEnabled(), SETTLE)
      .toBe(true)
    const reads = await page.evaluate(
      () =>
        performance
          .getEntriesByType('resource')
          .filter((entry) => new URL(entry.name).pathname === '/api/session')
          .length,
    )
    expect(reads).toBe(1)
  } finally {
    await page.close()
  }
})

test('F30-AC62: Given a visitor who is not signed in, When /my/communities opens, Then the header’s way in comes back to it, as the page’s own button does', async () => {
  const { page, errors } = await open('/my/communities')
  const link = page.locator('.site-header .account .sign-in')
  await link.waitFor(SETTLE)
  expect(await link.textContent()).toBe('ログイン')
  expect(await link.getAttribute('href')).toBe('/login?to=%2Fmy%2Fcommunities')
  expect(await page.locator('main a.button-primary').getAttribute('href')).toBe(
    '/login?to=%2Fmy%2Fcommunities',
  )
  // The page itself answers 401, which the browser reports; nothing else.
  expect(errors).toEqual([
    'Failed to load resource: the server responded with a status of 401 (Unauthorized)',
  ])
  await page.close()
})

test.each([['/'], ['/my/slides']])(
  'F03-AC220: Given a signed-in author, When %s opens, Then the header shows the language, the way to upload, the bell and their icon in this order, and the menu is closed',
  async (path) => {
    const cookie = await signIn(env, 'kobaken')
    const { page, errors } = await open(path, { cookie })
    const icon = page.locator(ICON)
    await icon.waitFor(SETTLE)
    expect(await letterOf(icon)).toBe('"k"')
    expect(await icon.getAttribute('aria-label')).toBe('メニュー (kobaken)')
    expect(await icon.getAttribute('aria-expanded')).toBe('false')
    const area = page.locator('.site-header .account')
    expect(
      await page
        .locator('.site-header :is(a, summary):visible')
        .evaluateAll((all) =>
          all.map((one) => [
            one.getAttribute('href'),
            one.getAttribute('aria-label') ?? one.textContent,
          ]),
        ),
    ).toEqual([
      ['/', 'slide.community'],
      [null, '表示言語: 日本語'],
      ['/upload', 'アップロード'],
      ['/notifications', 'お知らせ'],
      [null, 'メニュー (kobaken)'],
    ])
    // What is pressed is 44px; the circle drawn in it is 36px.
    for (const target of [icon, area.locator('a.bell')]) {
      const box = await target.boundingBox()
      expect([box?.width, box?.height]).toEqual([44, 44])
      const face = await target.locator(':scope > span').boundingBox()
      expect([face?.width, face?.height]).toEqual([36, 36])
    }
    expect(await page.locator(ITEMS).isVisible()).toBe(false)
    expect(errors).toEqual([])
    await page.close()
  },
)

test('F54-AC1 F03-AC278 F03-AC28 F30-AC63: Given a signed-in author, When their icon is pressed, Then the menu lists the profile, the decks (leading to /my/slides), the communities run (leading to /my/communities), the activity and the settings, and nothing to sign out, and closes on Escape or a click outside', async () => {
  const cookie = await signIn(env, 'kobaken')
  const { page } = await open('/', { cookie })
  const icon = page.locator(ICON)
  await icon.waitFor(SETTLE)
  const items = page.locator(ITEMS)

  await icon.click()
  expect(await items.isVisible()).toBe(true)
  await expect
    .poll(() => icon.getAttribute('aria-expanded'), SETTLE)
    .toBe('true')
  expect(
    await items
      .locator('a')
      .evaluateAll((links) =>
        links.map((link) => [link.getAttribute('href'), link.textContent]),
      ),
  ).toEqual([
    // The handle was taken from the login at the first sign-in.
    ['/@kobaken', 'プロフィール'],
    ['/my/slides', 'スライドの管理'],
    ['/my/communities', 'コミュニティの管理'],
    ['/my/activity', 'アクティビティ'],
    ['/settings', '設定'],
  ])
  expect(await items.locator('form, button').count()).toBe(0)

  await page.keyboard.press('Escape')
  expect(await items.isVisible()).toBe(false)
  await icon.click()
  expect(await items.isVisible()).toBe(true)
  await page.locator('footer').click({ position: { x: 2, y: 2 } })
  expect(await items.isVisible()).toBe(false)
  await page.close()
})

test('F28-AC112: Given an author on the settings of their account, When they sign out of this device there, Then the session ends, the top page opens, and nothing that this browser knew of them is left', async () => {
  const cookie = await signIn(env, 'kobaken')
  const { page, options, redirects } = await open('/settings/account', {
    cookie,
  })
  const icon = page.locator(ICON)
  await icon.waitFor(SETTLE)
  expect((await sessionOf(cookie)).signedIn).toBe(true)
  // The service does not say on the top page who is there: it is as this browser knows.
  options.session = 'waits'
  await page.getByRole('button', { name: 'この端末からログアウト' }).click()
  await page.waitForURL(`${TEST_ORIGIN}/`, { waitUntil: 'load', ...SETTLE })
  expect(redirects).toEqual([])
  expect((await sessionOf(cookie)).signedIn).toBe(false)
  expect(
    await page.evaluate(() => localStorage.getItem('slide:session')),
  ).toBeNull()
  expect(await icon.isVisible()).toBe(false)
  // The same cookie is sent again: the server no longer knows the session.
  options.session = undefined
  await page.goto(`${TEST_ORIGIN}/`)
  await page.locator('.site-header .account .sign-in').waitFor(SETTLE)
  expect(await icon.isVisible()).toBe(false)
  await page.unrouteAll({ behavior: 'ignoreErrors' })
  await page.close()
})

test('F03-AC277: Given a browser that was told who reads in it, When a page comes long before its scripts, Then the bell, the picture of their face and a menu that opens are there, and nothing of them moves or changes as the scripts come', async () => {
  const cookie = await signIn(env, 'kobaken')
  const { page, options } = await open('/', { cookie })
  const icon = page.locator(ICON)
  await icon.waitFor(SETTLE)
  const face = '/avatars/77?v=1'
  await page.evaluate((face) => {
    const kept = JSON.parse(localStorage.getItem('slide:session')!)
    const told = { ...kept, avatarUrl: face, unread: 2 }
    localStorage.setItem('slide:session', JSON.stringify(told))
  }, face)
  // The mark of what is unread pops out, and is measured at rest.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addInitScript((icon) => {
    new PerformanceObserver(() => {
      const isIn = document.querySelector(icon)?.getClientRects().length === 1
      Object.assign(window, { isInFirstPicture: isIn })
    }).observe({ type: 'paint', buffered: true })
  }, ICON)
  const scripts = Promise.withResolvers<void>()
  Object.assign(options, { scripts: scripts.promise, session: 'waits' })
  await page.goto(`${TEST_ORIGIN}/help`, { waitUntil: 'commit' })

  const area = page.locator('.site-header .account')
  await expect
    .poll(
      () =>
        page.evaluate(
          () => (window as { isInFirstPicture?: boolean }).isInFirstPicture,
        ),
      SETTLE,
    )
    .toBe(true)
  /** What is seen of them, and what the face is made of. */
  const seen = () =>
    area.evaluate((area) => {
      const picture = area.querySelector('img')!
      const parts = '.sign-in, .bell, .unread-dot, .avatar, .avatar img'
      return {
        places: [...area.querySelectorAll(parts)].map((part) => {
          const { x, y, width, height } = part.getBoundingClientRect()
          return [x, y, width, height]
        }),
        picture: ['src', 'srcset', 'sizes'].map((name) =>
          picture.getAttribute(name),
        ),
      }
    })
  const before = await seen()
  expect(before.places[0]).toEqual([0, 0, 0, 0])
  for (const [, , width] of before.places.slice(1))
    expect(width).toBeGreaterThan(9)
  expect(before.picture).toEqual([face, faceSrcset(face), '44px'])
  expect(await letterOf(icon)).toBe('"k"')

  const bell = page.locator('.site-header .bell')
  expect(await bell.getAttribute('aria-label')).toBe('お知らせ(2)')
  await icon.click()
  const profile = page
    .locator(ITEMS)
    .getByRole('link', { name: 'プロフィール' })
  expect(await profile.getAttribute('href')).toBe('/@kobaken')
  scripts.resolve()
  await expect
    .poll(() => icon.getAttribute('aria-label'), SETTLE)
    .toBe('メニュー (kobaken)')
  expect(await seen()).toEqual(before)
  expect(await profile.isVisible()).toBe(true)

  // The initial is there where the picture cannot be read.
  options.picture = 'fails'
  await page.evaluate(() => {
    const kept = localStorage.getItem('slide:session')!
    localStorage.setItem('slide:session', kept.replace('?v=1', '?v=2'))
  })
  await page.reload()
  await expect.poll(() => icon.locator('img').isVisible(), SETTLE).toBe(false)
  expect(await letterOf(icon)).toBe('"k"')
  await page.unrouteAll({ behavior: 'ignoreErrors' })
  await page.close()
}, 15_000)

test('F03-AC277: Given a visitor, When a page comes long before its scripts, Then the way in is there where this browser was told before that nobody is signed in, and neither it nor a menu where it was told nothing', async () => {
  const scripts = Promise.withResolvers<void>()
  const { page, options } = await open('/help', { scripts: scripts.promise })
  const link = page.locator('.site-header .account .sign-in')
  const isAnySeen = async () =>
    (await link.isVisible()) || (await page.locator(ICON).isVisible())
  await page.locator('main h1').waitFor(SETTLE)
  expect(await isAnySeen()).toBe(false)
  scripts.resolve()
  await link.waitFor(SETTLE)

  const later = Promise.withResolvers<void>()
  Object.assign(options, { scripts: later.promise, session: 'waits' })
  await page.goto(`${TEST_ORIGIN}/my/communities`, { waitUntil: 'commit' })
  await link.waitFor(SETTLE)
  expect(await link.getAttribute('href')).toBe('/login?to=%2Fmy%2Fcommunities')
  expect(await page.locator(ICON).isVisible()).toBe(false)
  later.resolve()
  await page.unrouteAll({ behavior: 'ignoreErrors' })
  await page.close()
}, 15_000)

test('F03-AC220: Given a signed-in author with an unread notification, When a page opens, Then the bell carries a dot and its name gives the number', async () => {
  const cookie = await signIn(env, 'kobaken')
  const { page } = await open('/help', { cookie })
  const bell = page.locator('.site-header .account a.bell')
  await bell.waitFor(SETTLE)
  expect(await bell.locator('.unread-dot').isVisible()).toBe(false)
  expect(await bell.getAttribute('aria-label')).toBe('お知らせ')

  await platform.env.DB.batch([
    platform.env.DB.prepare(
      "INSERT INTO accounts (user_id, handle, created_at) VALUES ('77', 'fan', 1)",
    ),
    platform.env.DB.prepare(
      "INSERT INTO notifications (id, recipient_user_id, kind, actor_user_id, created_at) SELECT 'n1', user_id, 'followed', '77', 1 FROM accounts WHERE handle = 'kobaken'",
    ),
  ])
  await page.goto(`${TEST_ORIGIN}/help`)
  await bell.locator('.unread-dot').waitFor(SETTLE)
  expect(await bell.getAttribute('aria-label')).toBe('お知らせ(1)')
  await page.close()
})
