import { openTestBrowser } from '../test-open-browser'
import { afterAll, beforeAll, expect, test } from 'vitest'
import type { Browser } from 'playwright'
import { getPlatformProxy } from 'wrangler'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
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
    session?: 'fails' | 'waits' | 'refuses'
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
    if (options.session === 'fails' && url.pathname === '/api/session')
      return route.abort()
    if (options.session === 'refuses' && url.pathname === '/api/session')
      return route.fulfill({ status: 429, body: 'Too many requests' })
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
  await page.goto(`${TEST_ORIGIN}${path}`)
  return { page, errors, options, redirects }
}

test.each([
  ['/', '/login?to=top'],
  ['/help', '/login'],
  ['/terms', '/login'],
])(
  'F48-AC9 F28-AC31 F30-AC63: Given a visitor who is not signed in, When %s opens, Then the header’s way in leads to the login page, with the page to come back to where one is accepted, the communities run are not shown, and the page allows the request',
  async (path, href) => {
    const { page, errors } = await open(path)
    const link = page.locator('.site-header .account a')
    await expect.poll(() => link.textContent(), SETTLE).toBe('ログイン')
    expect(await link.getAttribute('href')).toBe(href)
    expect(
      await page.locator('.site-header a[href^="/communities/"]').count(),
    ).toBe(0)
    expect(
      await page.locator('.account a[href="/my/sticky-notes"]').count(),
    ).toBe(0)
    expect(errors).toEqual([])
    await page.close()
  },
)

test('Given a fresh top page, when the header and upload area initialize, then both use the same session request', async () => {
  const { page } = await open('/')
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
  const link = page.locator('.site-header .account a')
  await expect.poll(() => link.textContent(), SETTLE).toBe('ログイン')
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
  'F03-AC25: Given a signed-in author, When %s opens, Then the header shows only the bell and their icon, with no link to their slides and no button to add slides, and the menu is closed',
  async (path) => {
    const cookie = await signIn(env, 'kobaken')
    const { page, errors } = await open(path, { cookie })
    const icon = page.locator(ICON)
    await expect.poll(() => icon.count(), SETTLE).toBe(1)
    expect(await icon.textContent()).toBe('k')
    expect(await icon.getAttribute('aria-label')).toBe('メニュー (kobaken)')
    expect(await icon.getAttribute('aria-expanded')).toBe('false')
    const area = page.locator('.site-header .account')
    expect(
      await area
        .locator(':scope > a')
        .evaluateAll((links) =>
          links.map((link) => [
            link.getAttribute('href'),
            link.textContent || link.getAttribute('aria-label'),
          ]),
        ),
    ).toEqual([['/notifications', 'お知らせ']])
    expect(await area.locator('a.add, [href="/my/slides/new"]').count()).toBe(0)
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

test('F48-AC9 F03-AC172 F03-AC28 F30-AC63: Given a signed-in author, When their icon is pressed, Then the menu lists the profile, the decks (leading to /my/slides), the communities run (leading to /my/communities), the settings and signing out, and closes on Escape or a click outside', async () => {
  const cookie = await signIn(env, 'kobaken')
  const { page } = await open('/', { cookie })
  const icon = page.locator(ICON)
  await expect.poll(() => icon.count(), SETTLE).toBe(1)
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
    ['/my/sticky-notes', '付箋'],
    ['/settings', '設定'],
  ])
  const logout = items.locator('form')
  expect(await logout.getAttribute('action')).toMatch(/\/auth\/logout$/)
  expect(await logout.getAttribute('method')).toBe('post')
  expect(await logout.locator('button').textContent()).toBe('ログアウト')

  await page.keyboard.press('Escape')
  expect(await items.isVisible()).toBe(false)
  await icon.click()
  expect(await items.isVisible()).toBe(true)
  await page.locator('footer').click({ position: { x: 2, y: 2 } })
  expect(await items.isVisible()).toBe(false)
  await page.close()
})

test('Given a signed-in author with the menu open, When signing out is pressed, Then the session ends and the next page shows the way in', async () => {
  const cookie = await signIn(env, 'kobaken')
  const { page, options, redirects } = await open('/', { cookie })
  const icon = page.locator(ICON)
  await expect.poll(() => icon.count(), SETTLE).toBe(1)
  await icon.click()
  // Signing out ends by reading the page again. That reading is waited for:
  // a visit started before it would be interrupted by it. Its session is
  // left unanswered, so what it shows is only what this browser kept.
  options.session = 'waits'
  const readAgain = page.waitForEvent('load')
  const ended = page.waitForResponse(
    (response) => response.url() === `${TEST_ORIGIN}/auth/logout`,
  )
  await page.locator(`${ITEMS} button`).click()
  await readAgain
  // The script asks for JSON, so the server ends the session without the
  // form's redirect, and the page itself is read again.
  expect((await ended).status()).toBe(204)
  expect(redirects).toEqual([])
  // It is the top page that was read again, by the script: a form sent as
  // written would have left the browser on the answer of /auth/logout.
  expect(page.url()).toBe(`${TEST_ORIGIN}/`)
  const area = page.locator('.site-header .account')
  expect(await area.count()).toBe(1)
  // The icon kept from the last visit is forgotten before any answer comes.
  expect(await area.locator(':scope > *').count()).toBe(0)
  expect(await page.locator(ICON).count()).toBe(0)
  // The same cookie is sent again: the server no longer knows the session.
  options.session = undefined
  await page.goto(`${TEST_ORIGIN}/`)
  const link = page.locator('.site-header .account a')
  await expect.poll(() => link.textContent(), SETTLE).toBe('ログイン')
  expect(await page.locator(ICON).count()).toBe(0)
  await page.unrouteAll({ behavior: 'ignoreErrors' })
  await page.close()
})

test('Given the session cannot be asked, When the top page opens, Then the header falls back to the way in', async () => {
  const { page } = await open('/', { session: 'fails' })
  const link = page.locator('.site-header .account a')
  await expect.poll(() => link.textContent(), SETTLE).toBe('ログイン')
  expect(await link.getAttribute('href')).toBe('/login?to=top')
  await page.unrouteAll({ behavior: 'ignoreErrors' })
  await page.close()
})

test('Given an author whose last visit was signed in, When the next page opens and the session has not answered yet, Then their icon is already shown', async () => {
  const cookie = await signIn(env, 'kobaken')
  const { page, options } = await open('/', { cookie })
  const icon = page.locator(ICON)
  await expect.poll(() => icon.count(), SETTLE).toBe(1)

  options.session = 'waits'
  await page.goto(`${TEST_ORIGIN}/my/slides`, { waitUntil: 'domcontentloaded' })
  await expect.poll(() => icon.count(), SETTLE).toBe(1)
  expect(await icon.textContent()).toBe('k')
  await page.unrouteAll({ behavior: 'ignoreErrors' })
  await page.close()
}, 15_000)

test('Given an author who signed out since their last visit, When the next page opens, Then the kept icon is replaced by the way in', async () => {
  const cookie = await signIn(env, 'kobaken')
  const { page, options } = await open('/', { cookie })
  const icon = page.locator(ICON)
  await expect.poll(() => icon.count(), SETTLE).toBe(1)

  options.cookie = undefined
  await page.goto(`${TEST_ORIGIN}/`)
  const link = page.locator('.site-header .account a')
  await expect.poll(() => link.textContent(), SETTLE).toBe('ログイン')
  expect(await link.getAttribute('href')).toBe('/login?to=top')
  expect(await icon.count()).toBe(0)
  await page.close()
}, 15_000)

test('Given an author whose last visit was signed in, When the session refuses to answer, Then their icon stays', async () => {
  const cookie = await signIn(env, 'kobaken')
  const { page, options } = await open('/', { cookie })
  const icon = page.locator(ICON)
  await expect.poll(() => icon.count(), SETTLE).toBe(1)

  options.session = 'refuses'
  const refused = page.waitForResponse((response) =>
    response.url().endsWith('/api/session'),
  )
  await page.goto(`${TEST_ORIGIN}/`)
  await refused
  await expect.poll(() => icon.count(), SETTLE).toBe(1)
  expect(await page.locator('.site-header .account a.bell').count()).toBe(1)
  await page.close()
})

test('Given a kept answer naming a picture somewhere else, When the next page opens before the session answers, Then no picture is asked for', async () => {
  const { page, options } = await open('/')
  // The first page keeps its own answer when it comes, which may be after
  // the page has loaded. It is waited for, so it cannot replace what is
  // kept below.
  const wayIn = page.locator('.site-header .account a.sign-in')
  await expect.poll(() => wayIn.count(), SETTLE).toBe(1)
  await page.evaluate(() =>
    localStorage.setItem(
      'slide:session',
      JSON.stringify({
        signedIn: true,
        login: 'kobaken',
        handle: 'kobaken',
        avatarUrl: 'https://evil.example/a.png',
      }),
    ),
  )
  options.session = 'waits'
  await page.goto(`${TEST_ORIGIN}/`, { waitUntil: 'domcontentloaded' })
  const icon = page.locator(ICON)
  await expect.poll(() => icon.count(), SETTLE).toBe(1)
  expect(await icon.locator('img').count()).toBe(0)
  await page.unrouteAll({ behavior: 'ignoreErrors' })
  await page.close()
})

test('F03-AC24: Given a signed-in author with an unread notification, When a page opens, Then the bell carries a dot and its name gives the number', async () => {
  const cookie = await signIn(env, 'kobaken')
  const { page } = await open('/help', { cookie })
  const bell = page.locator('.site-header .account a.bell')
  await expect.poll(() => bell.count(), SETTLE).toBe(1)
  expect(await bell.locator('.unread-dot').count()).toBe(0)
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
  await expect.poll(() => bell.locator('.unread-dot').count(), SETTLE).toBe(1)
  expect(await bell.getAttribute('aria-label')).toBe('お知らせ(1)')
  await page.close()
})

const sessionOf = async (cookie: string) =>
  (
    await server.fetch(
      new Request(`${TEST_ORIGIN}/api/session`, { headers: { cookie } }),
      env,
    )
  ).json() as Promise<{ signedIn: boolean }>

test('Given an author who signs out before the page’s own session answer has come, When that answer says they are signed in and comes after the sign-out, Then it is not kept and the page read again shows no icon', async () => {
  const cookie = await signIn(env, 'kobaken')
  const { page } = await open('/', { cookie })
  const icon = page.locator(ICON)
  await expect.poll(() => icon.count(), SETTLE).toBe(1)
  // What the server said while the session still stood.
  const stale = await sessionOf(cookie)
  expect(stale.signedIn).toBe(true)

  // The next page's question is held. The page read again after signing
  // out is left unanswered, so it shows only what this browser kept.
  let answerStale = () => {}
  const held = new Promise<void>((resolve) => {
    answerStale = resolve
  })
  let asked = 0
  await page.route(`${TEST_ORIGIN}/api/session`, async (route) => {
    asked += 1
    if (asked > 1) return
    await held
    await route.fulfill({ json: stale })
  })
  await page.goto(`${TEST_ORIGIN}/`)
  // Drawn from the last visit, so it can be pressed before the answer.
  await expect.poll(() => icon.count(), SETTLE).toBe(1)

  const acted = page.evaluate(async () => {
    const result = (window as Window & { slideSession?: Promise<unknown> })
      .slideSession
    if (!result) throw new Error('The shared session read is missing')
    return result
  })

  // The sign-out has been answered once the page asks to be read again.
  // That reading is held until the old page has acted on the stale answer.
  await page.route(`${TEST_ORIGIN}/`, async (route) => {
    answerStale()
    expect(await acted).toBeNull()
    await route.fallback()
  })
  const readAgain = page.waitForEvent('load')
  await icon.click()
  await page.locator(`${ITEMS} button`).click()
  await readAgain

  expect(page.url()).toBe(`${TEST_ORIGIN}/`)
  await expect.poll(() => asked, SETTLE).toBe(2)
  expect((await sessionOf(cookie)).signedIn).toBe(false)
  expect(
    await page.evaluate(() => localStorage.getItem('slide:session')),
  ).toBeNull()
  expect(await page.locator(ICON).count()).toBe(0)
  await page.unrouteAll({ behavior: 'ignoreErrors' })
  await page.close()
})

// These pages allow no form to be sent, so signing out cannot be a form.
test.each([['/help'], ['/terms'], ['/no-such-page'], ['/my/slides']])(
  'F03-AC24: Given a signed-in author on %s, When they sign out from the header’s menu, Then the session ends, the page policy refuses nothing, and the next page shows the way in',
  async (path) => {
    const cookie = await signIn(env, 'kobaken')
    const { page, errors } = await open(path, { cookie })
    const icon = page.locator(ICON)
    await expect.poll(() => icon.count(), SETTLE).toBe(1)
    expect((await sessionOf(cookie)).signedIn).toBe(true)

    await icon.click()
    await page.locator(`${ITEMS} button`).click()

    await expect
      .poll(async () => (await sessionOf(cookie)).signedIn, SETTLE)
      .toBe(false)
    const link = page.locator('.site-header .account a.sign-in')
    await expect.poll(() => link.count(), SETTLE).toBe(1)
    expect(await page.locator(ICON).count()).toBe(0)
    expect(
      errors.filter((error) => /Content Security Policy/.test(error)),
    ).toEqual([])
    // What the browser kept of the session is forgotten once it has ended.
    expect(
      await page.evaluate(() => localStorage.getItem('slide:session')),
    ).not.toContain('"signedIn":true')
    await page.close()
  },
)

test('Given signing out cannot be answered, When it is pressed, Then the kept session stays and the author is still shown as signed in', async () => {
  const cookie = await signIn(env, 'kobaken')
  const { page } = await open('/help', { cookie })
  const icon = page.locator(ICON)
  await expect.poll(() => icon.count(), SETTLE).toBe(1)
  const logout = `${TEST_ORIGIN}/auth/logout`
  let retried = false
  // Keep the retry pending so it cannot change the session being checked.
  await page.route(logout, () => {
    retried = true
  })
  await page.route(logout, (route) => route.abort(), { times: 1 })

  await icon.click()
  const button = page.locator(`${ITEMS} button`)
  await Promise.all([
    page.waitForEvent('requestfailed', (request) => request.url() === logout),
    button.click(),
  ])
  await expect
    .poll(async () => {
      if (!retried) await button.click()
      return retried
    }, SETTLE)
    .toBe(true)

  expect((await sessionOf(cookie)).signedIn).toBe(true)
  expect(await icon.isVisible()).toBe(true)
  expect(
    await page.evaluate(() => localStorage.getItem('slide:session')),
  ).toContain('"signedIn":true')
  await page.unrouteAll({ behavior: 'ignoreErrors' })
  await page.close()
})
