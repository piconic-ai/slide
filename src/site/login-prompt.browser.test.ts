import { seedCommunity } from '../communities/test-communities'
import { openTestBrowser } from '../test-open-browser'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { chromium, firefox, webkit, type Browser, type Page } from 'playwright'
import { drizzle } from 'drizzle-orm/d1'
import { follows } from '../db/schema'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
import {
  INVITED_ID,
  OWNER_ID,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
  withInvited,
} from '../publication/test-support'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = {
  ...withInvited(testEnv(platform.env)),
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env
let browser: Browser
let alice = ''
beforeAll(async () => {
  await applyMigrations(platform.env.DB)
  alice = await signIn(env, 'alice')
  await signIn(env, 'bob', { id: INVITED_ID })
  await seedPublic(platform.env.DB, 'talk', 2, 'Bob’s talk', INVITED_ID)
  await seedPublic(platform.env.DB, 'keynote', 1, 'Alice’s keynote', OWNER_ID)
  await drizzle(platform.env.DB)
    .insert(follows)
    .values({
      follower_user_id: OWNER_ID,
      followee_user_id: INVITED_ID,
      created_at: 1,
    })
    .onConflictDoNothing()
  await seedCommunity(platform.env.DB, {
    id: 43,
    handle: 'kanagawapm',
    links: ['https://kanagawapm.connpass.com/'],
    creator: INVITED_ID,
  })
  const name = process.env.BROWSER ?? 'chromium'
  const engine = { chromium, firefox, webkit }[name]
  if (!engine) throw new Error('Unknown browser: ' + name)
  browser = await openTestBrowser(engine)
})
afterAll(async () => {
  await browser?.close()
  await platform.dispose()
})

const SETTLE = { timeout: 10000 }
const DIALOG = 'dialog.login-prompt[open]'

/** A page of the service answered by the Worker; the writes it sends are kept. */
async function open(path: string, cookie = '', javaScriptEnabled = true) {
  const page = await browser.newPage({ locale: 'ja-JP', javaScriptEnabled })
  const writes: string[] = []
  await page.route('**/*', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin !== TEST_ORIGIN) return route.abort()
    if (request.method() !== 'GET')
      writes.push(`${request.method()} ${url.pathname}`)
    const { origin: _origin, ...headers } = await request.allHeaders()
    headers['accept-language'] = 'ja-JP'
    if (cookie) headers.cookie = cookie
    const response = await server.fetch(
      new Request(url, {
        method: request.method(),
        headers,
        body: request.postData(),
        redirect: 'manual',
      }),
      env,
    )
    if (response.status >= 300 && response.status < 400)
      return route.fulfill({ status: 200, contentType: 'text/html', body: '' })
    await route.fulfill({
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: Buffer.from(await response.arrayBuffer()),
    })
  })
  await page.goto(`${TEST_ORIGIN}${path}`)
  return { page, writes }
}

const focused = (page: Page) =>
  page.evaluate(
    () =>
      document.activeElement?.getAttribute('data-login-prompt') ??
      document.activeElement?.textContent?.trim(),
  )

test('F21-AC46, F21-AC47: Given a visitor on Bob’s profile, When they press Follow, Then the named modal keeps focus inside as they tab, the background stays still, and nothing is sent', async () => {
  const { page, writes } = await open('/@bob')
  await page.getByRole('link', { name: 'フォロー', exact: true }).click()
  const dialog = page.locator(DIALOG)
  await expect.poll(() => dialog.count(), SETTLE).toBe(1)
  expect(
    await page
      .getByRole('dialog', {
        name: 'フォローするには、ログインしてください',
        exact: true,
      })
      .isVisible(),
  ).toBe(true)
  expect(await focused(page)).toBe('ログインして続ける')
  expect(
    await page.evaluate(() => getComputedStyle(document.body).overflow),
  ).toBe('hidden')
  await page
    .locator('a[data-login-prompt="follow"]')
    .first()
    .evaluate((link) => link.focus())
  expect(await focused(page)).toBe('ログインして続ける')
  expect(writes).toEqual([])
  await page.keyboard.press('Tab')
  expect(await focused(page)).toBe('閉じる')
  await page.keyboard.press('Tab')
  expect(await focused(page)).toBe('ログインして続ける')
  await page.keyboard.press('Shift+Tab')
  expect(await focused(page)).toBe('閉じる')
  await page.close()
})

test.each(['Escape', 'close'])(
  'F21-AC47: Given the modal is open, When it is closed by %s, Then it goes, focus returns to Follow, and the page scrolls again',
  async (how) => {
    const { page } = await open('/@bob')
    const follow = page.getByRole('link', { name: 'フォロー', exact: true })
    await follow.focus()
    await page.keyboard.press('Enter')
    await expect.poll(() => page.locator(DIALOG).count(), SETTLE).toBe(1)
    if (how === 'Escape') await page.keyboard.press('Escape')
    else await page.getByRole('button', { name: '閉じる' }).click()
    await expect.poll(() => page.locator(DIALOG).count(), SETTLE).toBe(0)
    expect(await focused(page)).toBe('follow')
    expect(
      await page.evaluate(() => getComputedStyle(document.body).overflow),
    ).not.toBe('hidden')
    expect(
      await page
        .locator('main')
        .evaluate((main) => (main as HTMLElement).inert),
    ).toBe(false)
    await page.close()
  },
)

test('F21-AC61: Given the modal is open on Bob’s followers list, When its sign-in link is read, Then it goes to the login page and back to that list', async () => {
  const { page } = await open('/@bob/followers')
  await page.getByRole('link', { name: '@alice さんをフォローする' }).click()
  await expect.poll(() => page.locator(DIALOG).count(), SETTLE).toBe(1)
  expect(
    await page
      .getByRole('link', { name: 'ログインして続ける' })
      .getAttribute('href'),
  ).toBe('/login?to=%2F%40bob%2Ffollowers')
  await page.close()
})

test('F21-AC49: Given an English visitor, When they press Follow, Then the modal speaks English', async () => {
  const { page } = await open('/@bob?lang=en')
  await page.getByRole('link', { name: 'Follow', exact: true }).click()
  await expect.poll(() => page.locator(DIALOG).count(), SETTLE).toBe(1)
  expect(await page.locator(`${DIALOG} h2`).textContent()).toBe(
    'Sign in to follow',
  )
  expect(await focused(page)).toBe('Sign in to continue')
  await page.getByRole('button', { name: 'Close' }).click()
  await page.close()
})

test('F03-AC91: Given a visitor on Bob’s slides, When they press Report in the menu, Then the report modal opens, and closing it puts focus on the menu’s button', async () => {
  const { page, writes } = await open('/@bob/talk')
  await page.locator('summary[aria-label="そのほかの操作"]').click()
  await page.getByRole('link', { name: '通報する' }).click()
  await expect.poll(() => page.locator(DIALOG).count(), SETTLE).toBe(1)
  expect(await page.locator(`${DIALOG} h2`).textContent()).toBe(
    '通報するには、ログインしてください',
  )
  await page.keyboard.press('Escape')
  await expect.poll(() => page.locator(DIALOG).count(), SETTLE).toBe(0)
  expect(
    await page.evaluate(() =>
      document.activeElement?.getAttribute('aria-label'),
    ),
  ).toBe('そのほかの操作')
  expect(writes).toEqual([])
  await page.close()
})

test('F03-AC90: Given a visitor on Bob’s slides, When they press Mute this author, Then the mute modal opens and nothing is sent', async () => {
  const { page, writes } = await open('/@bob/talk')
  await page.locator('summary[aria-label="そのほかの操作"]').click()
  await page.getByRole('link', { name: 'この作者をミュート' }).click()
  await expect.poll(() => page.locator(DIALOG).count(), SETTLE).toBe(1)
  expect(await page.locator(`${DIALOG} h2`).textContent()).toBe(
    'ミュートするには、ログインしてください',
  )
  expect(writes).toEqual([])
  await page.close()
})

test.each([
  ['follows', 401],
  ['mutes', 401],
  ['blocks', 200],
] as const)(
  'Given scripts are disabled, when the reader opens the %s link from page 3, then its confirmation keeps the author and page',
  async (collection, status) => {
    const where = '/@bob/talk/3'
    const { page, writes } = await open(
      where,
      collection === 'blocks' ? alice : '',
      false,
    )
    try {
      if (collection !== 'follows')
        await page.locator('details.more-menu > summary').click()
      const target = '/' + collection + '/new'
      const received = page.waitForResponse(
        (response) => new URL(response.url()).pathname === target,
      )
      // The end card carries its own follow link, hidden until it opens.
      await page.locator('a[href^="' + target + '?"]:not(.end-card *)').click()
      expect((await received).status()).toBe(status)
      const url = new URL(page.url())
      expect(url.searchParams.get('handle')).toBe('bob')
      expect(url.searchParams.get('slide')).toBe(where)
      expect(writes).toEqual([])
    } finally {
      await page.close()
    }
  },
)

test('F21-AC45: Given a signed-in reader, When Bob’s profile opens and the follow button is pressed, Then no modal opens and the form is sent', async () => {
  const { page, writes } = await open('/@bob', alice)
  // Alice already follows Bob, so the button releases the follow.
  await page.locator('.follow-form button').click()
  await expect.poll(() => writes.length, SETTLE).toBeGreaterThan(0)
  expect(await page.locator(DIALOG).count()).toBe(0)
  expect(writes[0]).toBe('POST /follows/bob/release')
  await page.close()
})

test('F21-AC61: Given the slides were turned to page 5 before the modal opens, When its sign-in link is read, Then it returns to page 5, not the page first loaded', async () => {
  const { page } = await open('/@bob/talk')
  // What /share.js does to the links when the slides say which page shows.
  await page.evaluate(() => {
    for (const link of document.querySelectorAll<HTMLAnchorElement>(
      'a[data-slide-return]',
    ))
      link.href = link.href.replace(/slide=[^&]*/, 'slide=%2F%40bob%2Ftalk%2F5')
  })
  await page.locator('a[data-login-prompt="follow"]:not(.end-card *)').click()
  await expect.poll(() => page.locator(DIALOG).count(), SETTLE).toBe(1)
  expect(
    await page
      .getByRole('link', { name: 'ログインして続ける' })
      .getAttribute('href'),
  ).toBe('/login?to=%2F%40bob%2Ftalk%2F5')
  await page.close()
})

test('F21-AC47: Given the modal is open, When a press starts on the panel and ends on the backdrop, Then it stays open, and a press on the backdrop alone closes it', async () => {
  const { page } = await open('/@bob')
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.getByRole('link', { name: 'フォロー', exact: true }).click()
  await expect.poll(() => page.locator(DIALOG).count(), SETTLE).toBe(1)
  const panel = await page.locator('.login-prompt-panel').boundingBox()
  if (!panel) throw new Error('no panel')
  await page.mouse.move(panel.x + 20, panel.y + 20)
  await page.mouse.down()
  await page.mouse.move(5, 5)
  await page.mouse.up()
  expect(await page.locator(DIALOG).count()).toBe(1)
  await page.mouse.click(5, 5)
  await expect.poll(() => page.locator(DIALOG).count(), SETTLE).toBe(0)
  await page.close()
})

test('F31-AC2: Given a reader returning to the community from a personal profile, When community follow is pressed, Then only the community dialog opens with a return to this page', async () => {
  const { page, writes } = await open('/@kanagawapm')
  try {
    const follow = page
      .locator('a[data-login-prompt="follow-community"]')
      .first()
    for (const visit of ['direct', 'return']) {
      if (visit === 'return') {
        await page.goto(`${TEST_ORIGIN}/@bob`)
        await page.goBack()
      }
      await follow.click()
      const dialog = page.getByRole('dialog', {
        name: 'フォローするには、ログインしてください',
      })
      await expect.poll(() => dialog.isVisible(), SETTLE).toBe(true)
      expect(await dialog.getByRole('link').getAttribute('href')).toBe(
        '/login?to=%2F%40kanagawapm',
      )
      expect(await dialog.innerText()).toContain('フォローしたコミュニティ')
      await page.keyboard.press('Escape')
      await expect.poll(() => page.locator(DIALOG).count(), SETTLE).toBe(0)
    }
    expect(writes).toEqual([])
  } finally {
    await page.close()
  }
})

test.each([375, 1280])(
  'F21-AC46: Given a %ipx profile, When the dialog opens and its module is later unavailable, Then the actions fit and the ordinary follow link still reaches sign-in',
  async (width) => {
    const { page, writes } = await open('/@bob')
    try {
      await page.setViewportSize({ width, height: 780 })
      await page.getByRole('link', { name: 'フォロー', exact: true }).click()
      const panel = page.locator(`${DIALOG} .login-prompt-panel`)
      await panel.waitFor()
      const box = await panel.boundingBox()
      expect(box).not.toBeNull()
      expect(box!.x).toBeGreaterThanOrEqual(0)
      expect(box!.x + box!.width).toBeLessThanOrEqual(width)
      await page.route(
        '**/components/assets/components/LoginPrompt*.js',
        (route) => route.abort(),
      )
      await page.reload()
      await page.getByRole('link', { name: 'フォロー', exact: true }).click()
      await expect
        .poll(() => new URL(page.url()).pathname, SETTLE)
        .toBe('/follows/new')
      expect(new URL(page.url()).searchParams.get('slide')).toBe('/@bob')
      expect(writes).toEqual([])
    } finally {
      await page.close()
    }
  },
)
