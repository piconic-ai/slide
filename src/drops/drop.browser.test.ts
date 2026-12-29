import { openTestBrowser } from '../test-open-browser'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import type { Browser, Page } from 'playwright'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import {
  accounts,
  authorshipDisputes,
  decks,
  deployments,
  uploadFiles,
} from '../db/schema'
import { authSession } from '../db/auth-schema'
import { applyMigrations } from '../db/test-migrations'
import { applyAuthorCommand } from '../publication/author'
import {
  INVITED_ID,
  keepInvited,
  OWNER_ID,
  resetTables,
  seedDeck,
  seedDeployment,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
  withInvited,
} from '../publication/test-support'
import {
  dropFiles,
  expectUploadFailure,
  openPage,
  type Exchange,
} from './test-browser'
import { makeZip, type ZipFixtureEntry } from './test-zip'

// The browser loads the compiled drop component from the build.
const platform = await getPlatformProxy<Env>({ persist: false })
const database = platform.env.DB
const db = drizzle(database)
const env = withInvited(testEnv(platform.env))
let browser: Browser
let cookie = ''

// Other browser tests run at the same time, and a drop is several round
// trips, so each wait and each test gets longer than the default.
const SETTLE = { timeout: 60000 }
vi.setConfig({ testTimeout: 120000, hookTimeout: 60000 })
const ZONE = '[data-drop-zone="new"]'
/** Where a slide is put, signed in or not (F22-AC55). */
const PAGE = '/upload'
const html = (title: string, body = '<h1>one</h1>') => ({
  name: 'My Talk.html',
  type: 'text/html',
  text: `<!doctype html><head><title>${title}</title></head><body>${body}</body>`,
})
// The page of a slide nobody published asks for a cover that is not there
// yet; /share.js hides the picture. Nothing else may fail.
const failures = (exchanges: readonly Exchange[]) =>
  exchanges.filter(
    ({ status, path }) => status >= 400 && !path.startsWith('/covers/'),
  )
const notACover = (error: string) => !/status of 404/.test(error)
const starts = (exchanges: readonly { method: string }[]) =>
  exchanges.filter(({ method }) => method !== 'GET')

beforeAll(async () => {
  await applyMigrations(database)
  browser = await openTestBrowser()
})
beforeEach(async () => {
  await resetTables(database)
  cookie = await signIn(env, 'alice')
})
afterAll(async () => {
  await browser?.close()
  await platform.dispose()
})

test('F22-AC33, F22-AC47: Given a signed-in author on the page to upload, When they drop one HTML file, Then its private slide opens and index.html keeps the original bytes', async () => {
  const { page, errors, exchanges } = await openPage(browser, env, PAGE, {
    cookie,
  })
  await expect
    .poll(() => page.locator(`${ZONE} [data-drop-choose]`).isEnabled(), SETTLE)
    .toBe(true)

  const dropped = html('Drop Talk', '<h1>日本語</h1>\r\n')
  await dropFiles(page, ZONE, [dropped])

  await page.waitForURL(`${TEST_ORIGIN}/@alice/drop-talk`, SETTLE)
  await expect
    .poll(() => page.locator('h1').textContent(), SETTLE)
    .toBe('Drop Talk')
  expect(
    await db
      .select({ slug: decks.slug, public: decks.public_deployment_id })
      .from(decks),
  ).toEqual([{ slug: 'drop-talk', public: null }])
  expect(
    await db
      .select({ state: deployments.state, source: deployments.source })
      .from(deployments),
  ).toEqual([{ state: 'ready', source: 'browser' }])
  const file = await db.select().from(uploadFiles).get()
  expect(file?.path).toBe('index.html')
  const stored = await platform.env.UPLOADS.get(file!.object_key!)
  expect(new Uint8Array(await stored!.arrayBuffer())).toEqual(
    new TextEncoder().encode(dropped.text),
  )
  expect(failures(exchanges)).toEqual([])
  expect(errors.filter(notACover)).toEqual([])
  await page.context().close()
})

test('F22-AC2: Given a signed-in author using only the keyboard, When they reach "Choose a file" with Tab, press Enter and pick a file, Then the same happens as with a drop', async () => {
  const { page } = await openPage(browser, env, PAGE, { cookie })
  // Listening from the start has the browser hand file choosers to the test
  // before any key is pressed; turned on only at the press, the first
  // chooser of a page was sometimes missed on a busy machine.
  page.on('filechooser', () => {})
  const choose = page.locator(`${ZONE} [data-drop-choose]`)
  await expect.poll(() => choose.isEnabled(), SETTLE).toBe(true)
  // Tab reaches the button without a pointer.
  for (let presses = 0; presses < 30; presses++) {
    await page.keyboard.press('Tab')
    if (await choose.evaluate((element) => element === document.activeElement))
      break
  }
  expect(
    await choose.evaluate((element) => element === document.activeElement),
  ).toBe(true)

  const chooser = page.waitForEvent('filechooser', SETTLE)
  await page.keyboard.press('Enter')
  await (
    await chooser
  ).setFiles({
    name: 'keyboard.html',
    mimeType: 'text/html',
    buffer: Buffer.from(html('Keyboard Talk').text),
  })

  await page.waitForURL(`${TEST_ORIGIN}/@alice/keyboard-talk`, SETTLE)
  expect(await db.$count(decks)).toBe(1)
  await page.context().close()
})

test.each(['ja', 'en'])(
  'F03-AC37: Given a signed-in author without scripts in %s, When opening the slides list, Then the edit link opens their deck',
  async (lang) => {
    await seedPublic(database, 'talk', 1, 'Talk')
    const context = await browser.newContext({ javaScriptEnabled: false })
    try {
      const { page } = await openPage(browser, env, '/my/slides?lang=' + lang, {
        cookie,
        context,
      })
      expect(await page.locator('html').getAttribute('lang')).toBe(lang)
      const row = page.locator('.deck-row')
      expect(await row.locator('.deck-row-cover').getAttribute('href')).toBe(
        '/@alice/talk',
      )
      await row.locator('.deck-row-edit').click()
      expect(new URL(page.url()).pathname).toBe('/my/slides/talk')
    } finally {
      await context.close()
    }
  },
)

test('F22-AC36: Given a signed-in author on the list of their slides, When they drop one HTML file there, Then the page of the new slide opens', async () => {
  const { page, errors, exchanges } = await openPage(
    browser,
    env,
    '/my/slides',
    {
      cookie,
    },
  )
  await expect
    .poll(() => page.locator(`${ZONE} [data-drop-choose]`).isEnabled(), SETTLE)
    .toBe(true)

  await dropFiles(page, ZONE, [html('日本語の題名')])

  // The title spells no slug, so the file's name does.
  await page.waitForURL(`${TEST_ORIGIN}/@alice/my-talk`, SETTLE)
  await expect
    .poll(() => page.locator('h1').textContent(), SETTLE)
    .toBe('日本語の題名')
  expect(failures(exchanges)).toEqual([])
  expect(errors.filter(notACover)).toEqual([])
  await page.context().close()
})

test('Given an upload on the author list waiting for its first response, When the author opens another slide, Then the old frame sends no files and leaves that slide open', async () => {
  await seedPublic(database, 'talk', 1, 'Talk')
  const started = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  const { page, exchanges } = await openPage(browser, env, '/my/slides', {
    cookie,
    hold: (method, path) => {
      if (method === 'POST' && path === '/api/slides') {
        started.resolve()
        return release.promise
      }
    },
  })
  try {
    await page.locator(ZONE + ' [data-drop-choose]:enabled').waitFor()
    await dropFiles(page, ZONE, [html('Abandoned upload')])
    await started.promise
    await page.locator('.deck-row-edit').click()
    await page.waitForURL(TEST_ORIGIN + '/my/slides/talk', SETTLE)
    release.resolve()
    await expect
      .poll(
        () =>
          exchanges.some(
            ({ method, path }) => method === 'POST' && path === '/api/slides',
          ),
        SETTLE,
      )
      .toBe(true)
    await page
      .locator('[data-drop-zone="replace"] [data-drop-choose]:enabled')
      .waitFor()
    expect(exchanges.filter(({ method }) => method === 'PUT')).toEqual([])
    expect(new URL(page.url()).pathname).toBe('/my/slides/talk')
  } finally {
    release.resolve()
    await page.context().close()
  }
})

test('Given an author document cached before the drop component, When it loads the fixed script URLs and a file is dropped, Then it still opens the uploaded slide', async () => {
  const { page } = await openPage(browser, env, '/my/slides', { cookie })
  try {
    const cached = TEST_ORIGIN + '/cached-author-list'
    await page.route(cached, async (route) =>
      route.fulfill({
        contentType: 'text/html',
        headers: {
          'Content-Security-Policy': "default-src 'self'; script-src 'self'",
        },
        body: '<!doctype html><html lang="ja"><section class="drop-zone" data-drop-zone="new"><p data-drop-title>スライドをドロップして追加</p><button data-drop-choose disabled>ファイルを選ぶ</button><input type="file" data-drop-input hidden><p data-drop-note>HTML、zip に対応。</p><script type="module" src="/drop.js"></script></section></html>',
      }),
    )
    const loaded = Promise.all(
      ['/drop.js', '/drop-core.js'].map((path) =>
        page.waitForResponse(
          (response) => response.url() === TEST_ORIGIN + path,
        ),
      ),
    )
    await page.goto(cached)
    expect((await loaded).map((response) => response.status())).toEqual([
      200, 200,
    ])
    await page.locator(ZONE + ' [data-drop-choose]:enabled').waitFor()
    await dropFiles(page, ZONE, [html('Old document')])
    await page.waitForURL(TEST_ORIGIN + '/@alice/old-document', SETTLE)
    expect(await db.$count(decks)).toBe(1)
  } finally {
    await page.context().close()
  }
})

test('F47-AC27: Given twenty existing slides, When the author drops another, Then its viewer opens and the account holds twenty-one slides', async () => {
  for (let index = 0; index < 20; index++) {
    const slug = `existing-${index}`
    await seedDeck(database, slug)
    await seedDeployment(database, slug)
  }
  const { page } = await openPage(browser, env, PAGE, { cookie })
  try {
    await page.locator(ZONE + ' [data-drop-choose]:enabled').waitFor()
    await dropFiles(page, ZONE, [html('Twenty first')])
    await page.waitForURL(TEST_ORIGIN + '/@alice/twenty-first', SETTLE)
    expect(await db.$count(decks)).toBe(21)
  } finally {
    await page.context().close()
  }
})

test('F22-AC38: Given an author taken off the registration while signed in, When they drop a file on the page to upload, Then nothing is sent or received: the service no longer knows them, so the file waits for a sign-in, which tells them it is by invitation', async () => {
  const removed = await signIn(env, 'bob', { id: INVITED_ID })
  // Bob is taken off the invitations now.
  await keepInvited(platform.env.DB, [OWNER_ID])
  const onlyFirst = testEnv(platform.env)
  const { page, exchanges } = await openPage(browser, onlyFirst, PAGE, {
    cookie: removed,
  })
  await expect
    .poll(() => page.locator(`${ZONE} [data-drop-choose]`).isEnabled(), SETTLE)
    .toBe(true)

  await dropFiles(page, ZONE, [html('Not Invited')])

  await expect
    .poll(() => page.locator(ZONE).getAttribute('data-picked'), SETTLE)
    .toBe('')
  expect(starts(exchanges)).toEqual([])
  expect(await db.$count(decks)).toBe(0)
  expect(await db.$count(deployments)).toBe(0)
  // The way on is the sign-in, which refuses them and says why.
  expect(
    await page
      .locator(ZONE)
      .getByRole('link', { name: 'ログインして続ける' })
      .getAttribute('href'),
  ).toMatch(/^\/login\?to=upload&drop=[0-9a-f-]{36}$/)
  expect(
    await signIn(onlyFirst, 'bob', { id: INVITED_ID, invited: false }),
  ).toBe('')
  const told = await server.fetch(
    new Request(`${TEST_ORIGIN}/login`),
    onlyFirst,
  )
  expect(await told.text()).toContain('招待制')
  await page.context().close()
})

test.each([
  ['ja', 'upload', '招待制'],
  ['ja', 'header', '招待制'],
  ['en', 'upload', 'invitation'],
  ['en', 'header', 'invitation'],
])(
  'F22-AC38: an invitation removed in the open %s slide list is explained when the %s request is first',
  async (lang, first, message) => {
    const session = await signIn(env, 'bob', { id: INVITED_ID })
    let removed: Env | undefined
    const { page, exchanges } = await openPage(
      browser,
      env,
      '/my/slides?lang=' + lang,
      {
        cookie: session,
        envNow: () => removed,
      },
    )
    try {
      await expect
        .poll(
          () => page.locator(ZONE + ' [data-drop-choose]').isEnabled(),
          SETTLE,
        )
        .toBe(true)
      await expect
        .poll(
          () => exchanges.some(({ path }) => path === '/api/session'),
          SETTLE,
        )
        .toBe(true)
      await keepInvited(platform.env.DB, [OWNER_ID])
      removed = testEnv(platform.env)
      if (first === 'header') {
        expect(
          await page.evaluate(async () => (await fetch('/api/session')).json()),
        ).toMatchObject({ signedIn: false })
        expect(
          await db.$count(authSession, eq(authSession.userId, INVITED_ID)),
        ).toBe(0)
      }

      await dropFiles(page, ZONE, [html('Not Invited')])

      await expect
        .poll(
          () =>
            exchanges.find(
              ({ method, path }) => method === 'POST' && path === '/api/slides',
            )?.status,
          SETTLE,
        )
        .toBe(first === 'header' ? 401 : 403)
      const alert = page.locator(ZONE + ' [role="alert"]')
      await expect
        .poll(() => alert.textContent(), { timeout: 5000 })
        .toContain(message)
      expect(
        await db.$count(authSession, eq(authSession.userId, INVITED_ID)),
      ).toBe(0)
      expect(await db.$count(decks)).toBe(0)
      expect(await db.$count(deployments)).toBe(0)
    } finally {
      await page.context().close()
    }
  },
)

test('F42-AC32, F36-AC37: Given a new author at the limit of the day, When they drop a file, Then nothing is received, the frame says why and when they can put up more, and links to the article', async () => {
  await db
    .update(accounts)
    .set({ created_at: Math.floor(Date.now() / 1000) - 60 })
    .where(eq(accounts.user_id, OWNER_ID))
  // A slide that was put up (it holds a ready version), so it counts toward
  // the limit of the day (F42-AC33).
  await seedDeck(platform.env.DB, 'earlier')
  await seedDeployment(platform.env.DB, 'earlier')
  await db.update(decks).set({ created_at: Math.floor(Date.now() / 1000) - 60 })
  const limited = {
    ...env,
    NEW_AUTHOR_LIMITS: { perDay: 1 },
  } as unknown as Env
  const { page, exchanges } = await openPage(browser, limited, PAGE, {
    cookie,
  })
  await expect
    .poll(() => page.locator(`${ZONE} [data-drop-choose]`).isEnabled(), SETTLE)
    .toBe(true)

  await dropFiles(page, ZONE, [html('One Too Many')])

  const alert = page.locator(`${ZONE} [role="alert"]`)
  await expect
    .poll(() => alert.textContent(), SETTLE)
    .toContain('今日はこれ以上置けません。')
  expect(await alert.textContent()).toMatch(
    /\d+:\d+\(日本時間\)から、また置けます/u,
  )
  const help = page.locator(`${ZONE} .help-link`)
  expect(await help.getAttribute('href')).toBe('/help/slides/daily-limit')
  expect(await db.$count(decks)).toBe(1)
  // Told once: a refusal that waits is not tried again.
  expect(
    exchanges.filter(
      ({ method, path }) => method === 'POST' && path === '/api/slides',
    ),
  ).toHaveLength(1)
  await page.context().close()
})

test('F22-AC58: Given a file being received, When the frame is looked at, Then it says so, names the file and its size, shows a progress bar, and takes no second file', async () => {
  const release = Promise.withResolvers<void>()
  const { page } = await openPage(browser, env, PAGE, {
    cookie,
    hold: (method) => (method === 'PUT' ? release.promise : undefined),
  })
  await expect
    .poll(() => page.locator(`${ZONE} [data-drop-choose]`).isEnabled(), SETTLE)
    .toBe(true)

  await dropFiles(page, ZONE, [html('Slow Talk')])

  const bar = page.locator(ZONE).getByRole('progressbar')
  await expect.poll(() => bar.isVisible(), SETTLE).toBe(true)
  expect(await bar.getAttribute('value')).toBe('0')
  expect(await bar.getAttribute('max')).toBe('1')
  expect(await bar.getAttribute('aria-valuetext')).toBe(
    '1 個のうち 0 個を受け取りました',
  )
  expect(await page.locator(`${ZONE} [data-drop-title]`).textContent()).toBe(
    'アップロードしています',
  )
  expect(await page.locator(`${ZONE} [data-drop-note]`).textContent()).toMatch(
    /^My Talk\.html\(\d+ KB\)$/,
  )
  expect(await page.locator(`${ZONE} [data-drop-choose]`).isVisible()).toBe(
    false,
  )
  expect(await page.locator(`${ZONE} [role="status"]`).textContent()).toBe(
    '終わると、このスライドを確かめる画面が開きます。',
  )
  await dropFiles(page, ZONE, [{ ...html('Second Talk'), name: 'second.html' }])
  release.resolve()

  await page.waitForURL(`${TEST_ORIGIN}/@alice/slow-talk`, SETTLE)
  expect(await db.$count(decks)).toBe(1)
  await page.context().close()
})

test('F22-AC57, F22-AC59: Given a frame that has just refused a file, When another is dragged in and out, Then the line is solid and the words say to let go only while it is over the frame itself, which keeps its size', async () => {
  const { page } = await openPage(browser, env, PAGE, { cookie })
  await page.setViewportSize({ width: 1000, height: 600 })
  await page.locator(ZONE + ' [data-drop-choose]:enabled').waitFor()
  // With the reason it is taller than the least it may be.
  await dropFiles(page, ZONE, [
    { name: 'talk.pdf', type: 'application/pdf', text: '%PDF' },
  ])
  await page.locator(`${ZONE} [role="alert"]`).waitFor()
  const transfer = await page.evaluateHandle(() => new DataTransfer())
  const drag = (type: string, over: string) =>
    page.dispatchEvent(`${ZONE} ${over}`, type, { dataTransfer: transfer })
  const looks = () =>
    page.locator(`${ZONE} .drop-frame`).evaluate((element) => ({
      line: getComputedStyle(element).borderTopStyle,
      says: element.querySelector('.drop-over')?.checkVisibility(),
      height: element.getBoundingClientRect().height,
    }))
  const before = await looks()
  expect(before).toMatchObject({ line: 'dashed', says: false })
  const held = { line: 'solid', says: true, height: before.height }

  // The field for a URL under it is no place for a file.
  await drag('dragenter', '[data-source-form] input')
  await drag('dragover', '[data-source-form] input')
  expect(await looks()).toEqual(before)

  // In over the button, on to what now lies over it, and out.
  await drag('dragenter', '[data-drop-choose]')
  expect(await looks()).toEqual(held)
  expect(await page.locator(`${ZONE} .drop-over`).innerText()).toBe(
    'ここで、はなしてください',
  )
  await drag('dragenter', '.drop-over')
  await drag('dragleave', '[data-drop-choose]')
  await drag('dragover', '.drop-over')
  expect(await looks()).toEqual(held)
  await drag('dragleave', '.drop-over')
  expect(await looks()).toEqual(before)

  // In over the button, and out at once.
  await drag('dragenter', '[data-drop-choose]')
  await drag('dragleave', '[data-drop-choose]')
  expect(await looks()).toEqual(before)

  // The drag is given up and the page is not told, but the mouse moves again.
  await drag('dragenter', '[data-drop-choose]')
  await page.mouse.move(10, 10)
  expect(await looks()).toEqual(before)
  await page.context().close()
})

/** Holds a file over the top page once its script takes one. */
async function holdOverTop(page: Page) {
  const transfer = await page.evaluateHandle(() => {
    const data = new DataTransfer()
    data.items.add(new File(['x'], 'held.html'))
    return data
  })
  const enter = async () => {
    await page.dispatchEvent('body', 'dragenter', { dataTransfer: transfer })
    return page.locator('.home-drop').isVisible()
  }
  await expect.poll(enter, SETTLE).toBe(true)
  return { transfer, enter }
}

test('F22-AC60: Given the top page, When a file is held over it and let go, Then the frame lies over the whole page while it is held, and the slide is put up as on the page to upload', async () => {
  const { page } = await openPage(browser, env, '/', { cookie })
  const { transfer, enter } = await holdOverTop(page)
  const cover = page.locator('.home-drop')
  expect(await cover.innerText()).toBe('ここで、はなしてください')
  expect(await cover.boundingBox()).toEqual({
    x: 0,
    y: 0,
    ...page.viewportSize(),
  })
  await cover.dispatchEvent('dragleave', { dataTransfer: transfer })
  expect(await cover.isVisible()).toBe(false)
  // A picture of the page itself is dragged: that is no file to put up.
  await page.dispatchEvent('body', 'dragstart')
  expect(await enter()).toBe(false)
  await page.dispatchEvent('body', 'dragend')
  expect(await enter()).toBe(true)
  // The drag is given up and the page is not told, but the mouse moves again.
  await page.mouse.move(100, 100)
  expect(await cover.isVisible()).toBe(false)
  expect(await enter()).toBe(true)

  await dropFiles(page, '.home-drop', [html('Dropped Anywhere')])

  await page.waitForURL(TEST_ORIGIN + '/@alice/dropped-anywhere', SETTLE)
  expect(await db.$count(decks)).toBe(1)
  await page.context().close()
})

/** What the frame says of a file it does not take. */
const refusalOf = (page: Page) => page.locator(`${ZONE} [role="alert"]`)

test('F22-AC60: Given a guest on the top page, When they let go of a file, Then the page to upload says why it takes none, keeps it until they sign in, or says that it was lost', async () => {
  const { page, exchanges } = await openPage(browser, env, '/')
  await holdOverTop(page)
  await dropFiles(page, '.home-drop', [
    { name: 'talk.pdf', type: 'application/pdf', text: '%PDF' },
  ])
  await expect
    .poll(() => refusalOf(page).textContent(), SETTLE)
    .toContain('HTML(.html)か zip のファイルを選んでください。')
  expect(page.url()).toBe(TEST_ORIGIN + PAGE)

  await page.goto(TEST_ORIGIN + '/')
  await holdOverTop(page)
  await dropFiles(page, '.home-drop', [html('Kept')])
  await page.locator('[data-drop-sign-in]:visible').waitFor(SETTLE)
  expect(await page.locator('.drop-file').innerText()).toContain('My Talk.html')
  expect(starts(exchanges)).toEqual([])
  await page.context().close()

  // A storage with no room, which says so only after it took the file.
  const { page: full } = await openPage(browser, env, '/')
  const devtools = await full.context().newCDPSession(full)
  await devtools.send('Storage.overrideQuotaForOrigin', {
    origin: TEST_ORIGIN,
    quotaSize: 1000,
  })
  await holdOverTop(full)
  await dropFiles(full, '.home-drop', [
    { name: 'lost.html', type: 'text/html', text: 'x'.repeat(2_000_000) },
  ])
  await expect
    .poll(() => refusalOf(full).textContent(), SETTLE)
    .toBe(
      'このブラウザではファイルを受け渡せませんでした。ここに、もう一度ドロップしてください。',
    )
  expect(full.url()).toBe(TEST_ORIGIN + PAGE)
  await full.context().close()
})

test('F22-AC56: Given a phone, When the page to upload opens, Then it asks to choose a file and not to drag one, and nothing is wider than the screen', async () => {
  const context = await browser.newContext({
    locale: 'ja-JP',
    viewport: { width: 320, height: 640 },
    hasTouch: true,
    // Firefox has no such option, and this test runs in Chromium only.
    isMobile: true,
  })
  const { page } = await openPage(browser, env, PAGE, { cookie, context })
  await page.locator(ZONE + ' [data-drop-choose]:enabled').waitFor()
  expect(await page.getByRole('heading', { level: 1 }).textContent()).toBe(
    'スライドをアップロード',
  )
  expect(await page.locator(ZONE + ' [data-drop-title]').isVisible()).toBe(
    false,
  )
  expect(await page.getByText('または', { exact: true }).isVisible()).toBe(
    false,
  )
  expect(
    await page.getByRole('button', { name: 'ファイルを選ぶ' }).isVisible(),
  ).toBe(true)
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true)
  // A tablet can hold a file over the frame all the same.
  await page.dispatchEvent(ZONE + ' .drop-frame', 'dragenter', {
    dataTransfer: await page.evaluateHandle(() => new DataTransfer()),
  })
  expect(await page.getByText('ここで、はなしてください').isVisible()).toBe(
    true,
  )
  await context.close()
})

test('Given the page in English, When a file is refused, Then the reason is in English', async () => {
  const { page, exchanges } = await openPage(browser, env, PAGE + '?lang=en', {
    cookie,
    lang: 'en-US',
  })
  await expect
    .poll(() => page.locator(`${ZONE} [data-drop-choose]`).isEnabled(), SETTLE)
    .toBe(true)

  await dropFiles(page, ZONE, [
    { name: 'talk.pdf', type: 'application/pdf', text: '%PDF' },
  ])

  await expect
    .poll(() => page.locator(`${ZONE} [role="alert"]`).textContent(), SETTLE)
    .toContain('Choose an HTML (.html) or a zip file.')
  expect(
    await page.locator(`${ZONE} [role="alert"] a`).getAttribute('href'),
  ).toBe('/help/slides/accepted-files')
  expect(starts(exchanges)).toEqual([])
  expect(await db.$count(decks)).toBe(0)
  expect(await page.locator(`${ZONE} [data-drop-choose]`).isEnabled()).toBe(
    true,
  )
  await page.context().close()
})

test('F22-AC8: Given slides dropped without the page script that turn pages by `#3`, When they are published and a reader turns a page in the viewer, Then the page number in the address changes', async () => {
  const paged = {
    ...env,
    CONTENT_ORIGIN: 'https://content.example',
  } as unknown as Env
  const { page } = await openPage(browser, paged, PAGE, {
    cookie,
    contentHost: 'content.example',
  })
  await expect
    .poll(() => page.locator(`${ZONE} [data-drop-choose]`).isEnabled(), SETTLE)
    .toBe(true)
  await dropFiles(page, ZONE, [
    html(
      'Paged Talk',
      `<button id="third" onclick="location.hash = '#3'">3</button>`,
    ),
  ])
  await page.waitForURL(`${TEST_ORIGIN}/@alice/paged-talk`, SETTLE)
  const [deck] = await db.select({ id: decks.id }).from(decks)
  const [version] = await db.select({ id: deployments.id }).from(deployments)
  expect(
    (
      await applyAuthorCommand(database, {
        ownerUserId: OWNER_ID,
        deckId: deck!.id,
        expectedRevision: 0,
        command: { kind: 'publish', deploymentId: version!.id },
        now: Math.floor(Date.now() / 1000),
      })
    ).kind,
  ).toBe('applied')

  await page.goto(`${TEST_ORIGIN}/@alice/paged-talk`)
  const third = page.frameLocator('iframe#deck').locator('#third')
  // A cross-origin frame can have layout before Chromium routes pointer input to it.
  await expect
    .poll(async () => {
      await third.hover(SETTLE)
      return third.evaluate((button) => button.matches(':hover'))
    }, SETTLE)
    .toBe(true)
  await third.click(SETTLE)

  await expect
    .poll(() => new URL(page.url()).pathname, SETTLE)
    .toBe('/@alice/paged-talk/3')
  await page.context().close()
})

// A 1×1 PNG, so the browser can tell a picture that loaded from one that
// did not.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
)
const zipPage = `<!doctype html><html><head><title>Zip Talk</title>
  <link rel="stylesheet" href="css/site.css"></head>
  <body><h1 id="title">Zipped</h1><img id="photo" src="img/photo.png"></body></html>`
const zipFile = (
  entries: readonly ZipFixtureEntry[],
  name = 'zip-talk.zip',
) => ({
  name,
  type: 'application/zip',
  bytes: makeZip(entries),
})
const withContent = {
  ...env,
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env

/** Publishes the only slide, as the author would from its page. */
async function publishOnlySlide() {
  const [deck] = await db.select({ id: decks.id }).from(decks)
  const [version] = await db.select({ id: deployments.id }).from(deployments)
  const result = await applyAuthorCommand(database, {
    ownerUserId: OWNER_ID,
    deckId: deck!.id,
    expectedRevision: 0,
    command: { kind: 'publish', deploymentId: version!.id },
    now: Math.floor(Date.now() / 1000),
  })
  expect(result.kind).toBe('applied')
}

test.each([
  [
    'F22-AC3, F22-AC5',
    'with index.html, a stylesheet, a picture and their AppleDouble files at its top',
    [
      { name: 'index.html', data: zipPage },
      { name: 'css/site.css', data: 'h1 { color: rgb(1, 2, 3); }' },
      { name: 'img/photo.png', data: PNG, method: 0 },
      { name: '._index.html', data: 'fork' },
      { name: 'img/._photo.png', data: 'fork' },
    ],
  ],
  [
    'F22-AC4',
    'whose files are all inside one folder, as macOS packs it',
    [
      { name: 'zip-talk/', data: '' },
      { name: 'zip-talk/index.html', data: zipPage },
      { name: 'zip-talk/css/site.css', data: 'h1 { color: rgb(1, 2, 3); }' },
      { name: 'zip-talk/img/photo.png', data: PNG, method: 0 },
      { name: 'zip-talk/.DS_Store', data: 'finder' },
      { name: '__MACOSX/zip-talk/._index.html', data: 'fork' },
    ],
  ],
] as const)(
  '%s: Given a signed-in author, When they drop a zip %s, Then the slide’s page opens, and the slide shows index.html with its stylesheet and picture loaded',
  async (_id, _name, entries) => {
    const { page } = await openPage(browser, withContent, PAGE, {
      cookie,
      contentHost: 'content.example',
    })
    await expect
      .poll(
        () => page.locator(`${ZONE} [data-drop-choose]`).isEnabled(),
        SETTLE,
      )
      .toBe(true)

    await dropFiles(page, ZONE, [zipFile(entries)])

    await page.waitForURL(`${TEST_ORIGIN}/@alice/zip-talk`, SETTLE)
    expect(
      (await db.select({ path: uploadFiles.path }).from(uploadFiles))
        .map(({ path }) => path)
        .sort(),
    ).toEqual(['css/site.css', 'img/photo.png', 'index.html'])
    await publishOnlySlide()
    await page.goto(`${TEST_ORIGIN}/@alice/zip-talk`)
    const frame = page.frameLocator('iframe#deck')
    await expect
      .poll(() => frame.locator('#title').textContent(), SETTLE)
      .toBe('Zipped')
    await expect
      .poll(
        () =>
          frame
            .locator('#title')
            .evaluate((element) => getComputedStyle(element).color),
        SETTLE,
      )
      .toBe('rgb(1, 2, 3)')
    await expect
      .poll(
        () =>
          frame
            .locator('#photo')
            .evaluate((element) => (element as HTMLImageElement).naturalWidth),
        SETTLE,
      )
      .toBe(1)
    await page.context().close()
  },
)

test('F22-AC36: Given a signed-in author on the list of their slides, When they drop a zip there, Then the page of the new slide opens', async () => {
  const { page } = await openPage(browser, env, '/my/slides', { cookie })
  await expect
    .poll(() => page.locator(`${ZONE} [data-drop-choose]`).isEnabled(), SETTLE)
    .toBe(true)

  await dropFiles(page, ZONE, [
    zipFile([{ name: 'index.html', data: zipPage }], 'From The List.zip'),
  ])

  await page.waitForURL(`${TEST_ORIGIN}/@alice/zip-talk`, SETTLE)
  await expect
    .poll(() => page.locator('h1').textContent(), SETTLE)
    .toBe('Zip Talk')
  await page.context().close()
})

test('Given a drop whose upload did not finish, When the author drops the same file again as the frame asks, Then the same upload is finished: one slide, of the name itself', async () => {
  let down = true
  const { page, exchanges } = await openPage(browser, env, PAGE, {
    cookie,
    controlTime: true,
    down: (method) => method === 'PUT' && down,
  })
  await expect
    .poll(() => page.locator(`${ZONE} [data-drop-choose]`).isEnabled(), SETTLE)
    .toBe(true)
  await dropFiles(page, ZONE, [html('Retry Talk')])
  await expectUploadFailure(page, exchanges)
  const [first] = await db.select({ id: deployments.id }).from(deployments)

  down = false
  await dropFiles(page, ZONE, [html('Retry Talk')])

  await page.waitForURL(`${TEST_ORIGIN}/@alice/retry-talk`, SETTLE)
  expect(
    await db
      .select({ id: deployments.id, state: deployments.state })
      .from(deployments),
  ).toEqual([{ id: first!.id, state: 'ready' }])
  expect(await db.select({ slug: decks.slug }).from(decks)).toEqual([
    { slug: 'retry-talk' },
  ])
  await page.context().close()
})

test('Given a file being received, When several files are dropped on the frame, Then the frame keeps showing the upload and says nothing else', async () => {
  const release = Promise.withResolvers<void>()
  const { page } = await openPage(browser, env, PAGE, {
    cookie,
    hold: (method) => (method === 'PUT' ? release.promise : undefined),
  })
  await expect
    .poll(() => page.locator(`${ZONE} [data-drop-choose]`).isEnabled(), SETTLE)
    .toBe(true)
  await dropFiles(page, ZONE, [html('Busy Talk')])
  await expect
    .poll(() => page.locator(ZONE).getByRole('progressbar').isVisible(), SETTLE)
    .toBe(true)

  await dropFiles(page, ZONE, [
    { ...html('Two'), name: 'two.html' },
    { ...html('Three'), name: 'three.html' },
  ])

  expect(await page.locator(ZONE).getAttribute('data-busy')).toBe('')
  expect(await page.locator(`${ZONE} [data-drop-title]`).textContent()).toBe(
    'アップロードしています',
  )
  expect(await page.locator(ZONE).getByRole('progressbar').isVisible()).toBe(
    true,
  )
  expect(await page.locator(`${ZONE} [role="alert"]`).count()).toBe(0)
  expect(await page.locator(`${ZONE} [data-drop-choose]`).isVisible()).toBe(
    false,
  )
  release.resolve()
  await page.waitForURL(`${TEST_ORIGIN}/@alice/busy-talk`, SETTLE)
  expect(await db.$count(decks)).toBe(1)
  await page.context().close()
})

test('F22-AC2: Given someone using only the keyboard, When the file they chose is refused, Then focus is back on "Choose a file", and while a file is received it stays inside the frame', async () => {
  const release = Promise.withResolvers<void>()
  const { page } = await openPage(browser, env, PAGE, {
    cookie,
    hold: (method) => (method === 'PUT' ? release.promise : undefined),
  })
  // Listening from the start has the browser hand file choosers to the test
  // before any key is pressed; turned on only at the press, the first
  // chooser of a page was sometimes missed on a busy machine.
  page.on('filechooser', () => {})
  const choose = page.locator(`${ZONE} [data-drop-choose]`)
  await expect.poll(() => choose.isEnabled(), SETTLE).toBe(true)
  const focusIsOn = () =>
    page.evaluate(() => {
      const active = document.activeElement
      if (active?.hasAttribute('data-drop-choose')) return 'choose'
      return active?.closest('[data-drop-zone]') ? 'frame' : 'elsewhere'
    })

  // Enter on the button, then a file the frame refuses.
  await choose.focus()
  const refused = page.waitForEvent('filechooser', SETTLE)
  await page.keyboard.press('Enter')
  await (
    await refused
  ).setFiles({
    name: 'talk.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF'),
  })
  await expect
    .poll(() => page.locator(`${ZONE} [role="alert"]`).count(), SETTLE)
    .toBe(1)
  expect(await focusIsOn()).toBe('choose')

  // Enter again chooses another file without leaving the frame.
  const taken = page.waitForEvent('filechooser', SETTLE)
  await page.keyboard.press('Enter')
  await (
    await taken
  ).setFiles({
    name: 'talk.html',
    mimeType: 'text/html',
    buffer: Buffer.from(html('Focus Talk').text),
  })
  await expect
    .poll(() => page.locator(ZONE).getByRole('progressbar').isVisible(), SETTLE)
    .toBe(true)
  expect(await focusIsOn()).toBe('frame')
  release.resolve()
  await page.waitForURL(`${TEST_ORIGIN}/@alice/focus-talk`, SETTLE)
  await page.context().close()
})

test('F22-AC6, F22-AC59: Given two files dropped at once, When the author retries with a zip containing a refused name, Then the alert changes to name that file and nothing is sent', async () => {
  const { page, exchanges } = await openPage(browser, env, PAGE, { cookie })
  await expect
    .poll(() => page.locator(`${ZONE} [data-drop-choose]`).isEnabled(), SETTLE)
    .toBe(true)

  await dropFiles(page, ZONE, [
    html('One'),
    { ...html('Two'), name: 'two.html' },
  ])
  const alert = page.locator(`${ZONE} [role="alert"]`)
  await expect
    .poll(() => alert.textContent(), SETTLE)
    .toContain('HTML(.html)か zip のファイルを選んでください。')
  expect(
    await alert.evaluate((element) => getComputedStyle(element).color),
  ).toBe('rgb(196, 22, 28)')
  // The frame is as it was, and takes another file.
  expect(await page.locator(ZONE).getAttribute('data-over')).toBeNull()
  expect(await page.locator(`${ZONE} [data-drop-title]`).textContent()).toBe(
    'ここにファイルをドラッグ&ドロップ',
  )
  expect(await page.locator(`${ZONE} [data-drop-choose]`).isEnabled()).toBe(
    true,
  )

  await dropFiles(page, ZONE, [
    zipFile([
      { name: 'index.html', data: zipPage },
      { name: 'img/100%.png', data: PNG, method: 0 },
    ]),
  ])

  await expect
    .poll(() => alert.textContent(), SETTLE)
    .toContain('img/100%.png は、名前に使えない文字を含むため受け取れません。')
  expect(starts(exchanges)).toEqual([])
  expect(await db.$count(decks)).toBe(0)
  await page.context().close()
})

const REPLACE = '[data-drop-zone="replace"]'
const viewerBody = (page: Page) =>
  page.frameLocator('iframe#deck').locator('#body').textContent(SETTLE)

test('F22-AC15: Given public slides, When the author drops a new version on their page, Then readers still get the earlier version at the share URL, and get the new one at the same URL once the author publishes it', async () => {
  const { page } = await openPage(browser, withContent, PAGE, {
    cookie,
    contentHost: 'content.example',
  })
  await expect
    .poll(() => page.locator(`${ZONE} [data-drop-choose]`).isEnabled(), SETTLE)
    .toBe(true)
  await dropFiles(page, ZONE, [
    html('Replace Talk', '<p id="body">first version</p>'),
  ])
  await page.waitForURL(`${TEST_ORIGIN}/@alice/replace-talk`, SETTLE)
  await publishOnlySlide()
  await page.goto(`${TEST_ORIGIN}/my/slides/replace-talk`)
  await expect
    .poll(
      () => page.locator(`${REPLACE} [data-drop-choose]`).isEnabled(),
      SETTLE,
    )
    .toBe(true)
  expect(await page.locator(REPLACE).getAttribute('data-deck')).toBe(
    'replace-talk',
  )

  // The version list orders ready timestamps to the nearest second.
  const first = await db
    .select({ readyAt: deployments.ready_at })
    .from(deployments)
    .get()
  await expect
    .poll(() => Math.floor(Date.now() / 1000), SETTLE)
    .toBeGreaterThan(first!.readyAt!)

  // When a new version is dropped on the slide's own page
  await dropFiles(page, REPLACE, [
    html('Replace Talk', '<p id="body">second version</p>'),
  ])
  await expect
    .poll(
      () =>
        db
          .select({ state: deployments.state })
          .from(deployments)
          .then((rows) => rows.map(({ state }) => state)),
      SETTLE,
    )
    .toEqual(['ready', 'ready'])

  // Then the page opens again with the version not published yet, not the viewer
  await expect
    .poll(
      () =>
        page
          .locator('[data-deck-frame="version"] [data-version-row="newer"]')
          .textContent(),
      SETTLE,
    )
    .toContain('この版を公開する')
  expect(page.url()).toBe(`${TEST_ORIGIN}/my/slides/replace-talk`)

  // And it is a version of the same slides, and readers see no change
  expect(await db.$count(decks)).toBe(1)
  const versions = await db
    .select({ id: deployments.id })
    .from(deployments)
    .orderBy(deployments.created_at, deployments.ready_at)
  const [deck] = await db
    .select({ public: decks.public_deployment_id, revision: decks.revision })
    .from(decks)
  const newer = versions.find(({ id }) => id !== deck!.public)
  expect(newer).toBeDefined()
  await page.goto(`${TEST_ORIGIN}/@alice/replace-talk`)
  expect(await viewerBody(page)).toBe('first version')

  // And once the author publishes the new version, the same URL shows it
  const published = await server.fetch(
    new Request(`${TEST_ORIGIN}/my/slides/replace-talk/publication`, {
      method: 'POST',
      headers: {
        Cookie: cookie,
        Origin: TEST_ORIGIN,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        action: 'publish',
        deploymentId: newer!.id,
        expectedRevision: String(deck!.revision),
      }).toString(),
    }),
    withContent,
  )
  expect(published.headers.get('location')).toBe(
    '/my/slides/replace-talk?result=applied',
  )
  await page.goto(`${TEST_ORIGIN}/@alice/replace-talk`)
  expect(await viewerBody(page)).toBe('second version')
  await page.context().close()
})

test('F22-AC15: Given the page of slides, When a file that is not taken is dropped on the replace frame, Then the reason shows there and no version is added', async () => {
  await db.insert(decks).values({
    id: 'key-talk',
    slug: 'talk',
    owner_user_id: OWNER_ID,
    created_at: 1,
  })
  const { page, exchanges } = await openPage(browser, env, '/my/slides/talk', {
    cookie,
  })
  await expect
    .poll(
      () => page.locator(`${REPLACE} [data-drop-choose]`).isEnabled(),
      SETTLE,
    )
    .toBe(true)

  await dropFiles(page, REPLACE, [
    { name: 'talk.pdf', type: 'application/pdf', text: '%PDF' },
  ])

  await expect
    .poll(() => page.locator(`${REPLACE} [role="alert"]`).textContent(), SETTLE)
    .toContain('HTML(.html)か zip のファイルを選んでください。')
  expect(starts(exchanges)).toEqual([])
  expect(await db.$count(deployments)).toBe(0)
  await page.context().close()
})

test('F22-AC14: Given slides that were never published, When the author opens the URL name field, Then it rejects an invalid name, accepts a valid one and offers a 44px submit button', async () => {
  await db.insert(decks).values({
    id: 'key-talk',
    slug: 'talk',
    owner_user_id: OWNER_ID,
    created_at: 1,
  })
  const { page } = await openPage(browser, env, '/my/slides/talk', { cookie })
  const form = page.locator('form[data-url-name-form]')
  const input = form.getByLabel('URL の末尾', { exact: true })
  expect(await input.isVisible()).toBe(false)
  await page.locator('#url > summary').click()
  expect(await input.isVisible()).toBe(true)

  // The input refuses, before sending, what could not be a name.
  await input.fill('Not A Name')
  expect(
    await input.evaluate((element) =>
      (element as HTMLInputElement).checkValidity(),
    ),
  ).toBe(false)
  await input.fill('kaigi-2026')
  expect(
    await input.evaluate((element) =>
      (element as HTMLInputElement).checkValidity(),
    ),
  ).toBe(true)
  expect(
    (await form.getByRole('button', { name: '変更する' }).boundingBox())
      ?.height,
  ).toBeGreaterThanOrEqual(44)
  await page.context().close()
})

test('F47-AC36, F47-AC37, F47-AC38: Given an uploaded slide with HTML metadata, When the author edits one field, uploads a new version and goes back to the source, Then only that field stays fixed until it follows the HTML again', async () => {
  const { page } = await openPage(browser, env, PAGE, {
    cookie,
    followNavigation: true,
  })
  try {
    await page.locator(ZONE + ' [data-drop-choose]:enabled').waitFor()
    await dropFiles(page, ZONE, [
      html(
        'Original',
        '<meta name="description" content="First description"><h1>First</h1>',
      ),
    ])
    await page.waitForURL(TEST_ORIGIN + '/@alice/original', SETTLE)
    await page.goto(TEST_ORIGIN + '/my/slides/original?item=title')
    await page.locator('#deck-title').fill('Author title')
    await page
      .locator('#title')
      .getByRole('button', { name: '保存する' })
      .click()
    await expect
      .poll(() => page.locator('.edit-look-title').innerText())
      .toBe('Author title')
    await page
      .getByRole('status')
      .filter({ hasText: '保存しました。' })
      .waitFor()
    expect(
      (await db.select().from(decks)).map((row) => [
        row.manual_title,
        row.manual_description,
      ]),
    ).toEqual([['Author title', null]])
    const zone = '[data-drop-zone="replace"]'
    await page.locator(zone + ' [data-drop-choose]:enabled').waitFor()
    const reloaded = page.waitForEvent(
      'framenavigated',
      (frame) =>
        frame === page.mainFrame() &&
        frame.url() === TEST_ORIGIN + '/my/slides/original',
    )
    await dropFiles(page, zone, [
      html(
        'Replacement',
        '<meta name="description" content="Second description"><h1>Second</h1>',
      ),
    ])
    await expect
      .poll(
        async () =>
          (await db.select().from(deployments)).filter(
            (row) => row.state === 'ready',
          ).length,
        SETTLE,
      )
      .toBe(2)
    await reloaded
    expect(await page.locator('#deck-title').inputValue()).toBe('Author title')
    expect(await page.locator('#deck-description').inputValue()).toBe(
      'Second description',
    )
    await page.locator('#description > summary').click()
    await page.locator('#deck-description').fill('Author description')
    await Promise.all([
      page.waitForEvent(
        'framenavigated',
        (frame) =>
          frame === page.mainFrame() && frame.url().includes('?metadata=saved'),
      ),
      page
        .locator('#description')
        .getByRole('button', { name: '保存する' })
        .click(),
    ])
    await expect
      .poll(
        async () =>
          (await db.select().from(deployments)).map((row) => row.description),
        SETTLE,
      )
      .toEqual(['Author description', 'Author description'])
    await page
      .getByRole('status')
      .filter({ hasText: '保存しました。' })
      .waitFor()
    await page.locator('#title > summary').click()
    const titleSource = page.locator('[data-source="title"]')
    // The note names what the version the editor shows says.
    const said = /資料に書かれているもの：(Original|Replacement)/.exec(
      (await titleSource.textContent()) ?? '',
    )?.[1]
    expect(said).toBeDefined()
    await titleSource.getByRole('button', { name: '資料の値に戻す' }).click()
    await page
      .getByRole('status')
      .filter({ hasText: '資料の値に戻しました。' })
      .waitFor()
    await expect
      .poll(() => page.locator('.edit-look-title').innerText())
      .toBe(said)
    // Each version shows its own HTML title, and the saved description stays.
    expect(
      (await db.select().from(deployments))
        .map((row) => [row.title, row.description])
        .sort(),
    ).toEqual([
      ['Original', 'Author description'],
      ['Replacement', 'Author description'],
    ])
    expect(
      await page
        .locator('[data-source="title"]')
        .getByRole('button', { name: '資料の値に戻す' })
        .count(),
    ).toBe(0)
  } finally {
    await page.context().close()
  }
})

test.each([
  ['a guest, who signs in on the way', false],
  ['an author', true],
])(
  'F47-AC1, F22-AC61: Given %s, When they add a slide by its URL on the page to upload, Then it is registered once as their draft',
  async (_who, member) => {
    const { page } = await openPage(browser, env, PAGE, {
      ...(member ? { cookie } : {}),
      followNavigation: true,
      signIn: async () => {
        expect(member).toBe(false)
        expect(await db.select().from(decks)).toHaveLength(0)
        return cookie
      },
    })
    try {
      await page
        .getByLabel('ほかのサイトのスライドは URL で')
        .fill('https://speakerdeck.com/example/guest')
      await page.getByRole('button', { name: '登録' }).click()
      await page.waitForURL(/\/my\/slides\/external-[a-f0-9-]+$/, SETTLE)
      expect(await db.select().from(decks)).toHaveLength(1)
      await page.goto(TEST_ORIGIN + '/my/slides')
      await page
        .locator('.deck-row')
        .filter({ hasText: 'speakerdeck.com/example/guest' })
        .getByText('作者のみ')
        .waitFor()
    } finally {
      await page.context().close()
    }
  },
)

test('F47-AC1, F47-AC3, F47-AC33, F47-AC34: Given the author’s drop area, When they correct a refused external URL and register it, Then the draft opens for editing and appears in their list', async () => {
  const { page } = await openPage(browser, env, '/my/slides', {
    cookie,
    followNavigation: true,
  })
  try {
    const url = page.getByLabel('ほかのサイトのスライドは URL で')
    const save = page.getByRole('button', { name: '登録' })
    await page.locator(ZONE + ' [data-drop-choose]:enabled').waitFor()
    await url.fill('https://user@example.org/talk')
    await save.click()
    await page
      .getByText('ユーザー名やパスワードを含む URL は登録できません。')
      .waitFor()
    await page.locator(ZONE + ' [data-drop-choose]:enabled').waitFor()
    expect(await url.inputValue()).toBe('https://user@example.org/talk')
    for (const source of [
      'https://talk/6',
      'https://192.0.2.1/a',
      'https://[2001:db8::1]/a',
    ]) {
      await url.fill(source)
      await save.click()
      await page
        .getByText(
          '公開されている資料の URL ではありません。ドットを含むドメイン名の URL を入力してください。',
        )
        .waitFor()
      expect(await url.inputValue()).toBe(source)
    }
    await url.fill('https://speakerdeck.com/example/talk')
    await save.click()
    await page.waitForURL(/\/my\/slides\/external-[a-f0-9-]+$/, SETTLE)
    expect(await page.locator(ZONE).count()).toBe(0)
    const manageUrl = page.url()
    await page.goto(TEST_ORIGIN + '/my/slides')
    const row = page
      .locator('.deck-row')
      .filter({ hasText: 'speakerdeck.com/example/talk' })
    expect(await row.getByText('作者のみ').count()).toBe(1)
    expect(
      new URL(
        (await row.locator('.deck-row-edit').getAttribute('href')) ?? '',
        TEST_ORIGIN,
      ).href,
    ).toBe(manageUrl)
  } finally {
    await page.context().close()
  }
})

test('F47-AC4, F47-AC50, F47-AC51, F47-AC57: Given another author registered the same document, When the author submits its URL, Then a warning offers the dispute button, whose page issues a code only when asked', async () => {
  const original = 'https://speakerdeck.com/example/claimed'
  const first = await server.fetch(
    new Request(TEST_ORIGIN + '/my/slides/register-external', {
      method: 'POST',
      headers: { Cookie: cookie, Origin: TEST_ORIGIN },
      body: new URLSearchParams({ url: original }),
    }),
    env,
  )
  expect(first.status).toBe(303)
  const second = await signIn(env, 'bob', { id: INVITED_ID })
  const { page } = await openPage(browser, env, '/my/slides', {
    cookie: second,
    followNavigation: true,
  })
  try {
    await page.locator(ZONE + ' [data-drop-choose]:enabled').waitFor()
    await page
      .getByLabel('ほかのサイトのスライドは URL で')
      .fill(original + '/')
    await page.getByRole('button', { name: '登録' }).click()
    await page
      .getByText('この資料は、ほかの作者がすでに登録しています。', {
        exact: false,
      })
      .waitFor()
    const dispute = page.getByRole('link', {
      name: '作者として異議を申し立てる',
      exact: true,
    })
    expect(await dispute.isVisible()).toBe(true)
    // A warning like the others, with the entry as a button of its own.
    expect(await page.locator('.notice-warning[role="alert"]').count()).toBe(1)
    expect(await dispute.getAttribute('class')).toBe('button-secondary')
    await dispute.click()
    const issue = page.getByRole('button', { name: '確認コードを発行する' })
    await issue.waitFor()
    // Opening the page recorded nothing.
    expect(await db.$count(authorshipDisputes)).toBe(0)
    await issue.click()
    const code = page.getByRole('textbox', { name: '確認コード' })
    await code.waitFor()
    expect(await code.inputValue()).toMatch(/^slide-[0-9a-f-]{36}$/)
    // The copy button shows once the field has hydrated.
    await page.getByRole('button', { name: 'コピー' }).waitFor()
    expect(
      await page.getByRole('button', { name: '確かめる' }).isVisible(),
    ).toBe(true)
    expect(await db.$count(authorshipDisputes)).toBe(1)
    expect(await db.$count(decks)).toBe(1)
  } finally {
    await page.context().close()
  }
})

test('F47-AC9, F47-AC10, F47-AC36, F47-AC51, F47-AC46, F47-AC61, F03-AC282: Given a Docswell URL, When the author registers, previews at its address, publishes and stops it, Then the author sees it with the band and an anonymous reader sees its player only during publication', async () => {
  const source = 'https://www.docswell.com/s/alice/ABC123-keynote'
  const canonical = '/@alice/docswell.com/s/alice/ABC123-keynote'
  const { page } = await openPage(browser, env, '/my/slides', {
    cookie,
    followNavigation: true,
  })
  try {
    await page.getByLabel('ほかのサイトのスライドは URL で').fill(source)
    await page.getByRole('button', { name: '登録' }).click()
    const publish = page.getByRole('button', { name: '公開する', exact: true })
    await publish.waitFor()
    expect(
      (await server.fetch(new Request(TEST_ORIGIN + canonical), env)).status,
    ).toBe(404)
    await page
      .getByRole('status')
      .filter({ hasText: '題名が資料の URL のままです。' })
      .waitFor()
    await page.locator('#deck-title').fill('External author title')
    await page
      .locator('#title')
      .getByRole('button', { name: '保存する' })
      .click()
    await expect
      .poll(() => page.locator('.edit-look-title').innerText())
      .toBe('External author title')
    await page
      .getByRole('status')
      .filter({ hasText: '保存しました。' })
      .waitFor()
    await page.locator('#description > summary').click()
    await page.locator('#deck-description').fill('External author description')
    await Promise.all([
      page.waitForEvent(
        'framenavigated',
        (frame) =>
          frame === page.mainFrame() && frame.url().includes('?metadata=saved'),
      ),
      page
        .locator('#description')
        .getByRole('button', { name: '保存する' })
        .click(),
    ])
    await page.waitForURL(
      /\/my\/slides\/external-[a-f0-9-]+\?metadata=saved$/,
      SETTLE,
    )
    await expect
      .poll(() => page.locator('#deck-description').inputValue())
      .toBe('External author description')
    const editing = page.url().replace(/\?.*$/, '')
    await page
      .locator('[data-deck-frame="look"]')
      .getByRole('link', { name: '見る', exact: true })
      .click()
    await page.waitForURL(TEST_ORIGIN + canonical, SETTLE)
    await page.locator('.stage iframe').waitFor()
    expect(await page.locator('.stage iframe').getAttribute('src')).toBe(
      'https://www.docswell.com/slide/ABC123/embed',
    )
    await page
      .getByText('External author description', { exact: true })
      .waitFor()
    const band = page.locator('[data-author-band]')
    await band
      .getByText('まだ公開していません。いまはあなただけが見ています。')
      .waitFor()
    expect(
      await band.getByRole('button', { name: '公開する', exact: true }).count(),
    ).toBe(1)
    const authorUrl = page.url()
    const edit = page
      .locator('.viewer-author')
      .getByRole('link', { name: '編集する' })
    await edit.click()
    await page.waitForURL(editing, SETTLE)
    expect((await server.fetch(new Request(authorUrl), env)).status).not.toBe(
      200,
    )
    const other = await signIn(env, 'bob', { id: INVITED_ID })
    expect(
      (
        await server.fetch(
          new Request(authorUrl, { headers: { Cookie: other } }),
          env,
        )
      ).status,
    ).toBe(404)
    expect(
      (
        await server.fetch(
          new Request(editing + '/metadata', {
            method: 'POST',
            headers: { Cookie: other, Origin: TEST_ORIGIN },
            body: new URLSearchParams({
              title: 'Another title',
              description: '',
            }),
          }),
          env,
        )
      ).status,
    ).toBe(404)
    await page.goto(editing)
    await publish.click()
    const stop = page.getByRole('button', { name: '公開を止める', exact: true })
    await stop.waitFor()
    const reader = await openPage(browser, env, canonical)
    try {
      expect(
        await reader.page.locator('.stage iframe').getAttribute('src'),
      ).toBe('https://www.docswell.com/slide/ABC123/embed')
      expect(
        await reader.page
          .locator('.viewer-author a[href="/@alice"] > span')
          .last()
          .textContent(),
      ).toBe('@alice')
      // Also in the menu, which is closed.
      expect(
        await reader.page
          .getByRole('link', { name: '編集する', includeHidden: true })
          .count(),
      ).toBe(0)
      await page.goto(TEST_ORIGIN + canonical)
      await page.getByLabel('そのほかの操作').click()
      await edit.click()
      await page.waitForURL(editing, SETTLE)
      await reader.page.getByLabel('そのほかの操作').click()
      const contest = reader.page.getByRole('link', {
        name: 'この資料の作者として異議を申し立てる',
      })
      expect(await contest.isVisible()).toBe(true)
      expect(await contest.getAttribute('href')).toMatch(
        /^\/reports\/authorship\//,
      )
      await stop.click()
      await page
        .getByRole('button', { name: 'もう一度公開する', exact: true })
        .waitFor()
      expect((await reader.page.reload())?.status()).toBe(404)
    } finally {
      await reader.page.context().close()
    }
  } finally {
    await page.context().close()
  }
})

test('F47-AC16, F47-AC18: Given a published external slide, When its author adds a related link and article, Then a reader can read and share it', async () => {
  const canonical = '/@alice/slides.example/notes'
  const slug = 'speaker-notes'
  await seedDeck(database, slug)
  await database
    .prepare(
      'INSERT INTO external_slides (deck_id,source_url,normalized_url,title,frame_refusal,published_at) VALUES (?,?,?,?,?,?)',
    )
    .bind(
      slug,
      'https://slides.example/notes',
      'https://slides.example/notes',
      '発表者ノート',
      'x-frame-options',
      1,
    )
    .run()
  const manage = '/my/slides/' + slug
  const { page } = await openPage(browser, env, manage, {
    cookie,
    followNavigation: true,
  })
  try {
    await page.locator('#links > summary').click()
    const links = page.locator('form.link-form')
    await links.locator('[name=url]').fill('https://conf.example/program')
    await links.locator('[name=title]').fill('イベントのプログラム')
    await links.getByRole('button', { name: '追加する' }).click()
    await page
      .getByText('イベントのプログラム', { exact: true })
      .first()
      .waitFor()
    await page.locator('a[href="' + manage + '/article"]').click()
    const saved = page.waitForResponse(
      (response) =>
        response.url().endsWith('/article/autosave') && response.ok(),
    )
    await page
      .getByRole('textbox', { name: '記事の本文(Markdown)' })
      .fill('この発表で紹介した実装を解説します。')
    await saved
    await page.goto(TEST_ORIGIN + manage)
    await page.getByRole('button', { name: '記事を公開する' }).click()
    await page.getByRole('button', { name: '記事の公開を止める' }).waitFor()
    const reader = await openPage(browser, env, canonical)
    try {
      await reader.page
        .locator('.slide-about > .viewer-article')
        .getByText('この発表で紹介した実装を解説します。')
        .waitFor()
      await reader.page
        .getByRole('link', { name: 'イベントのプログラム' })
        .waitFor()
      const menu = reader.page.locator('details.share-menu')
      await menu.locator('summary').click()
      expect(await menu.locator('#share-url').inputValue()).toBe(
        TEST_ORIGIN + canonical,
      )
      expect(
        await menu.locator('[data-viewer-copy="embed-code"]').count(),
      ).toBe(0)
    } finally {
      await reader.page.context().close()
    }
  } finally {
    await page.context().close()
  }
})
