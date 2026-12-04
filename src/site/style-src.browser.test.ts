import { drizzle } from 'drizzle-orm/d1'
import type { Browser, Locator, Page } from 'playwright'
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest'
import { getPlatformProxy } from 'wrangler'
import server from '../app/routes'
import { seedCommunity } from '../communities/test-communities'
import { communities } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { png } from '../profile/test-picture'
import {
  emailOf,
  lastCode,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { openTestBrowser } from '../test-open-browser'

// These service pages allow the service's stylesheet and no inline style:
// no style attribute, no style element. Each test loads one with scripts on,
// goes through what a person does there, and expects the browser to have
// blocked nothing. A style attribute written by a page or a component, or a
// widened policy, fails here. The pages with a DropZone (the top page and
// /my/slides…) still allow style attributes for its progress bar.

// Saves, uploads and page moves take longer than the default 5 seconds.
vi.setConfig({ testTimeout: 60_000 })

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env
const SETTLE = { timeout: 15_000 }
let browser: Browser
let cookie = ''
const opened: Page[] = []
beforeAll(async () => {
  await applyMigrations(db)
  cookie = await signIn(env, 'owner', { name: 'Owner' })
  await seedPublic(db, 'talk', 1, 'Talk')
  await seedCommunity(db, {
    id: 7,
    handle: 'kanagawapm',
    links: ['https://kanagawapm.connpass.com/'],
  })
  browser = await openTestBrowser()
})
afterEach(async () => {
  await Promise.all(
    opened.splice(0).map((page) => page.close().catch(() => {})),
  )
})
afterAll(async () => {
  await browser?.close()
  await platform.dispose()
})

type Visit = Readonly<{
  page: Page
  /** The style-src of every document the page loaded, in order. */
  styleSources: string[]
  /** Every CSP violation any of those documents reported. */
  violations: string[]
}>

/** Opens a page answered by the Worker, noting each document's style-src and every CSP violation. */
async function visit(
  path: string,
  signedIn: boolean,
  noFullscreen = false,
): Promise<Visit> {
  const page = await browser.newPage({
    locale: 'ja-JP',
    viewport: { width: 1280, height: 900 },
  })
  opened.push(page)
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  if (noFullscreen)
    await page.addInitScript(() => {
      Object.defineProperty(Element.prototype, 'requestFullscreen', {
        value: undefined,
        configurable: true,
      })
    })
  const styleSources: string[] = []
  const violations: string[] = []
  await page.exposeFunction('__noteViolation', (line: string) =>
    violations.push(line),
  )
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) =>
      (
        window as unknown as { __noteViolation: (line: string) => void }
      ).__noteViolation(
        `${location.pathname}: ${event.effectiveDirective} ${event.blockedURI} ${event.sample}`,
      ),
    )
  })
  await page.route('**/*', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin !== TEST_ORIGIN) return route.abort()
    const { origin: _origin, ...headers } = await request.allHeaders()
    const post = request.method() !== 'GET'
    const body = request.postDataBuffer()
    const response = await server.fetch(
      new Request(url, {
        method: request.method(),
        headers: {
          ...headers,
          ...(signedIn ? { cookie } : {}),
          ...(post ? { origin: TEST_ORIGIN } : {}),
        },
        body: post && body ? new Uint8Array(body) : undefined,
      }),
      env,
    )
    const policy = response.headers.get('content-security-policy')
    if (request.isNavigationRequest() && policy)
      styleSources.push(/style-src [^;]*/.exec(policy)?.[0] ?? policy)
    const location = response.headers.get('location')
    // The browser does not follow a fulfilled redirect to this made-up
    // origin, so the page is sent on by a refresh, a GET as after a 303.
    if (location)
      return route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: `<meta http-equiv="refresh" content="0;url=${new URL(location, url).href}">`,
      })
    await route.fulfill({
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: Buffer.from(await response.arrayBuffer()),
    })
  })
  await page.goto(`${TEST_ORIGIN}${path}`)
  await page.waitForLoadState('networkidle')
  return { page, styleSources, violations }
}

/** The page allowed the stylesheet alone, and nothing on it was blocked. */
async function expectNoInlineStyle({ page, styleSources, violations }: Visit) {
  await page.waitForLoadState('networkidle')
  expect(styleSources.length).toBeGreaterThan(0)
  expect(new Set(styleSources)).toEqual(new Set(["style-src 'self'"]))
  expect(violations).toEqual([])
}

/** A file input is enabled once its component has started. */
const hydrated = (input: Locator) =>
  expect.poll(() => input.isEnabled(), SETTLE).toBe(true)

const stored = async () => drizzle(db).select().from(communities).get()

const picture = (name: string) => ({
  name,
  mimeType: 'image/png',
  buffer: Buffer.from(png(600, 400)),
})

test('Given a reader on an author profile, When they switch the tabs and ask to follow, Then nothing inline is allowed or blocked', async () => {
  const seen = await visit('/@owner', false)
  const { page } = seen
  await page.getByRole('link', { name: /^コミュニティ/ }).click()
  await expect.poll(() => page.url(), SETTLE).toContain('/@owner/communities')
  await page.getByRole('link', { name: /^フォロワー/ }).click()
  await expect.poll(() => page.url(), SETTLE).toContain('/@owner/followers')
  await page.getByRole('link', { name: /^スライド/ }).click()
  await expect.poll(() => page.url(), SETTLE).toBe(`${TEST_ORIGIN}/@owner`)
  // The address changes before the router puts in the new body.
  await page.getByRole('link', { name: 'Talk', exact: true }).waitFor(SETTLE)
  await page.waitForLoadState('networkidle')
  // A reader who is not signed in is asked to sign in, on the page.
  await page.getByRole('link', { name: 'フォロー', exact: true }).click()
  await expect
    .poll(() => page.getByRole('dialog').isVisible(), SETTLE)
    .toBe(true)
  await expectNoInlineStyle(seen)
})

test.each([false, true])(
  'Given the public viewer (signed in: %s), When the reader goes full screen, opens sharing and returns, Then nothing inline is allowed or blocked',
  async (signedIn) => {
    const seen = await visit('/@owner/talk', signedIn, true)
    const { page } = seen
    // Where an iframe cannot go full screen, the page fills the window by
    // itself, which is the path that styles the document from a script.
    await page.locator('[data-viewer-fullscreen]').click()
    await page.locator('[data-viewer-fullscreen-exit]').click()
    await page
      .locator('details.share-menu > summary', { hasText: '共有' })
      .click()
    await page
      .getByRole('button', { name: 'URL をコピー', exact: true })
      .click()
    await expect
      .poll(
        () => page.getByRole('button', { name: 'コピーしました' }).count(),
        SETTLE,
      )
      .toBe(1)
    await page.getByRole('link', { name: 'Owner', exact: true }).click()
    await expect.poll(() => page.url(), SETTLE).toBe(`${TEST_ORIGIN}/@owner`)
    await expectNoInlineStyle(seen)
  },
)

test('Given the login page, When a person asks for a code and enters a wrong one, Then nothing inline is allowed or blocked', async () => {
  const seen = await visit('/login', false)
  const { page } = seen
  await page.getByLabel('メールアドレス').fill(emailOf('owner'))
  await page.getByRole('button', { name: 'コードを送る' }).click()
  // The code page comes back at the same address; its heading tells it apart.
  await page.getByRole('heading', { name: 'コードを入力' }).waitFor(SETTLE)
  expect(await lastCode(db, emailOf('owner'))).not.toBe('')
  await page.getByLabel('コード', { exact: true }).fill('000000')
  await page.getByRole('button', { name: 'ログイン', exact: true }).click()
  await expect
    .poll(() => page.getByRole('alert').innerText(), SETTLE)
    .toContain('コードが違います')
  await page.waitForLoadState('networkidle')
  await expectNoInlineStyle(seen)
})

test('Given a community admin on the edit page, When they pick a colour and pictures, add a link, look up a moderator and save, Then nothing inline is allowed or blocked', async () => {
  const seen = await visit('/@kanagawapm/edit', true)
  const { page } = seen
  await page.getByRole('radio', { name: '緑' }).check()
  await page.getByRole('button', { name: 'リンクを足す' }).click()
  await page.getByLabel('任命するアカウントのハンドル').fill('own')
  await page.getByLabel('説明').fill('A meeting in Kanagawa.')
  await page.getByRole('button', { name: '保存する' }).click()
  await expect.poll(() => page.url(), SETTLE).toContain('notice=saved')
  expect((await stored())?.color).toBe('green')
  for (const image of ['logo', 'cover'] as const) {
    // The picture is sent by a form of its own, which comes back here.
    const input = page.locator(`input[form="community-${image}-form"]`)
    await page.waitForLoadState('networkidle')
    await hydrated(input)
    const sending = page.waitForURL(`**/communities/7/${image}`, SETTLE)
    await input.setInputFiles(picture(`${image}.png`))
    await sending
    await page.waitForURL('**/@kanagawapm/edit**', SETTLE)
    await page.waitForLoadState('networkidle')
  }
  const kept = await stored()
  expect([kept?.logo_at, kept?.cover_at]).not.toContain(null)
  await expectNoInlineStyle(seen)
})

test('Given an author on settings, When they edit the profile, choose a picture, stop a notice and copy the MCP address, Then nothing inline is allowed or blocked', async () => {
  const seen = await visit('/settings', true)
  const { page } = seen
  await page.getByRole('button', { name: 'コピー' }).click()
  await page
    .getByRole('button', { name: /「フォローされた」の受け取りを止める/ })
    .click()
  await page.waitForLoadState('networkidle')
  await page.getByLabel('自己紹介').fill('Talks about HTML slides.')
  await page.getByRole('button', { name: '保存する' }).click()
  await expect.poll(() => page.url(), SETTLE).toContain('saved')
  const input = page.locator('#profile input[name="picture"]')
  await page.waitForLoadState('networkidle')
  await hydrated(input)
  await input.setInputFiles(picture('face.png'))
  await expect
    .poll(() => page.url(), SETTLE)
    .toContain('/settings?saved=picture')
  await expectNoInlineStyle(seen)
})

test('Given an author writing an article, When the text is saved, drawn beside the box and previewed in the viewer, Then nothing inline is allowed or blocked', async () => {
  const seen = await visit('/my/slides/talk/article', true)
  const { page } = seen
  await page.getByLabel('記事の本文(Markdown)').click()
  await page.keyboard.type(
    '# Heading\n\nSome **bold** text.\n\n| a | b |\n|:-|-:|\n| 1 | 2 |\n',
  )
  await expect
    .poll(() => page.locator('[data-autosave-status]').innerText(), SETTLE)
    .toContain('保存しました')
  await expect
    .poll(
      () => page.getByRole('complementary').getByRole('heading').count(),
      SETTLE,
    )
    .toBeGreaterThan(0)
  await page.getByRole('button', { name: 'ビューアーで見る' }).click()
  await page.getByRole('button', { name: '編集に戻る' }).click()
  await expect
    .poll(() => page.getByLabel('記事の本文(Markdown)').inputValue(), SETTLE)
    .toContain('Heading')
  await expectNoInlineStyle(seen)
})

test('Given an author on notifications, When they go to choose what they receive and stop one, Then nothing inline is allowed or blocked', async () => {
  const seen = await visit('/notifications', true)
  const { page } = seen
  await page.getByRole('link', { name: '受け取るお知らせを選ぶ' }).click()
  await expect.poll(() => page.url(), SETTLE).toContain('/settings')
  await page
    .getByRole('button', { name: /受け取りを(止める|再開する)/ })
    .first()
    .click()
  await page.waitForLoadState('networkidle')
  await expectNoInlineStyle(seen)
})

test('Given an author making a community, When they fill the form, add a link and create it, Then nothing inline is allowed or blocked', async () => {
  const seen = await visit('/communities/new', true)
  const { page } = seen
  await page.getByLabel('ハンドル').fill('styletest')
  await page.getByLabel('名前').fill('Style test')
  await page
    .getByRole('textbox', { name: '紐づけ用リンク 1' })
    .fill('https://styletest.connpass.com/')
  await page.getByRole('button', { name: 'リンクを足す' }).click()
  await page.getByRole('button', { name: '作る' }).click()
  await expect.poll(() => page.url(), SETTLE).toContain('/@styletest')
  await expectNoInlineStyle(seen)
})
