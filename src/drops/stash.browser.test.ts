import { openTestBrowser } from '../test-open-browser'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import type { Browser, Page } from 'playwright'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { decks, deployments } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  INVITED_ID,
  OWNER_ID,
  resetTables,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { dropFiles, expectUploadFailure, openPage } from './test-browser'

// The browser loads the compiled drop component from the build.
const platform = await getPlatformProxy<Env>({ persist: false })
const database = platform.env.DB
const db = drizzle(database)
const env = testEnv(platform.env)
let browser: Browser

// Other browser tests run at the same time, and a drop is several round
// trips, so each wait and each test gets longer than the default.
const SETTLE = { timeout: 60000 }
vi.setConfig({ testTimeout: 120000, hookTimeout: 60000 })
const ZONE = '[data-drop-zone="new"]'
/** Where a slide is put, signed in or not (F22-AC55). */
const PAGE = '/upload'
const talk = {
  name: 'Kept Talk.html',
  type: 'text/html',
  text: '<!doctype html><head><title>Kept Talk</title></head><body>k</body>',
}
const ready = (page: Page) =>
  expect
    .poll(() => page.locator(`${ZONE} [data-drop-choose]`).isEnabled(), SETTLE)
    .toBe(true)
const writes = (exchanges: readonly { method: string }[]) =>
  exchanges.filter(({ method }) => method !== 'GET')
/** What the browser keeps for the visitor, as the page's own script would read it. */
const kept = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<{ name: string; attempt: string } | null>((resolve) => {
        const opening = indexedDB.open('slide-drop', 1)
        opening.onupgradeneeded = () =>
          opening.result.createObjectStore('pending')
        opening.onsuccess = () => {
          const request = opening.result
            .transaction('pending')
            .objectStore('pending')
            .get('drop')
          request.onsuccess = () =>
            resolve(
              request.result
                ? {
                    name: request.result.file.name,
                    attempt: request.result.attempt,
                  }
                : null,
            )
        }
      }),
  )
/** A visitor who is not signed in picks a file on the page to upload. */
async function pickSignedOut(options: Parameters<typeof openPage>[3] = {}) {
  const visit = await openPage(browser, env, PAGE, options)
  await ready(visit.page)
  await dropFiles(visit.page, ZONE, [talk])
  await expect
    .poll(() => visit.page.locator(ZONE).getAttribute('data-picked'), SETTLE)
    .toBe('')
  return visit
}
const continueLink = (page: Page) =>
  page.locator(ZONE).getByRole('link', { name: 'ログインして続ける' })

beforeAll(async () => {
  await applyMigrations(database)
  browser = await openTestBrowser()
})
beforeEach(() => resetTables(database))
afterAll(async () => {
  await browser?.close()
  await platform.dispose()
})

test('F22-AC9: Given a visitor who is not signed in, When they pick a file on the page to upload, Then the frame shows the file\’s name and size with the way to sign in, and nothing is sent to the service', async () => {
  const { page, exchanges, errors } = await pickSignedOut()
  const zone = page.locator(ZONE)

  expect(await zone.locator('[data-drop-title]').textContent()).toBe(
    'このスライドを置きます',
  )
  expect(await zone.locator('.drop-file').textContent()).toBe(
    'Kept Talk.html(1 KB)',
  )
  const link = zone.getByRole('link', { name: 'ログインして続ける' })
  // Each showing of a kept file has its own token for the sign-in.
  expect(await link.getAttribute('href')).toMatch(
    /^\/login\?to=upload&drop=[0-9a-f-]{36}$/,
  )
  expect(
    await zone.getByRole('button', { name: '別のファイルにする' }).isVisible(),
  ).toBe(true)
  expect(await zone.locator('[data-drop-note]').textContent()).toBe(
    'ログインのあと、このページに戻って自動で受け取ります。公開するまでは自分だけが見られます。',
  )
  // The line turns solid, and the button to choose is out of the way.
  expect(
    await zone
      .locator('.drop-frame')
      .evaluate((element) => getComputedStyle(element).borderTopStyle),
  ).toBe('solid')
  expect(await zone.locator('[data-drop-choose]').isVisible()).toBe(false)
  // Only reads went out: who is signed in, and the page's own files.
  expect(writes(exchanges)).toEqual([])
  expect(await db.$count(decks)).toBe(0)
  expect(await kept(page)).toMatchObject({ name: 'Kept Talk.html' })
  expect(errors).toEqual([])
  await page.context().close()
})

test('F22-AC42: Given a file kept before signing in, When the visitor presses "Sign in to continue" and comes back signed in, Then the file is received once, and returning to the page with Back, directly or in another tab sends nothing more', async () => {
  const { page, exchanges } = await pickSignedOut({
    signIn: () => signIn(env, 'alice'),
  })
  const stored = await kept(page)

  await continueLink(page).click()

  await page.waitForURL(`${TEST_ORIGIN}/@alice/kept-talk`, SETTLE)
  await expect
    .poll(() => page.locator('h1').textContent(), SETTLE)
    .toBe('Kept Talk')
  expect(
    await db
      .select({ state: deployments.state, key: deployments.idempotency_key })
      .from(deployments),
  ).toEqual([
    // The attempt made when the file was kept names the upload.
    { state: 'ready', key: `new:${OWNER_ID}:${stored?.attempt}` },
  ])
  expect(
    await db.select({ public: decks.public_deployment_id }).from(decks),
  ).toEqual([{ public: null }])
  // The file is not kept any longer: the page again sends nothing.
  const sent = writes(exchanges).length
  await page.goBack()
  await ready(page)
  expect(writes(exchanges)).toHaveLength(sent)
  await page.goto(TEST_ORIGIN + PAGE)
  await ready(page)
  expect(await kept(page)).toBeNull()
  expect(writes(exchanges)).toHaveLength(sent)
  const other = await openPage(browser, env, PAGE, {
    cookie: await signIn(env, 'alice'),
    context: page.context(),
  })
  await ready(other.page)
  expect(writes(other.exchanges)).toEqual([])
  expect(await db.$count(decks)).toBe(1)
  expect(await db.$count(deployments)).toBe(1)
  await page.context().close()
})

test('F22-AC11: Given a file someone kept and walked away from, When another person signs in from the header and opens the page, Then nothing is sent in their name, they see the ordinary page, and the file is not kept for the next visitor', async () => {
  const before = await pickSignedOut()
  await before.page.close()
  // Signed in elsewhere: no "continue" was pressed for this file.
  const cookie = await signIn(env, 'alice')

  const { page, exchanges, errors } = await openPage(browser, env, PAGE, {
    cookie,
    context: before.page.context(),
  })
  await ready(page)

  expect(writes(exchanges)).toEqual([])
  expect(await db.$count(decks)).toBe(0)
  const zone = page.locator(ZONE)
  expect(await zone.getAttribute('data-picked')).toBeNull()
  expect(await zone.getAttribute('data-busy')).toBeNull()
  expect(await zone.locator('[data-drop-title]').textContent()).toBe(
    'ここにファイルをドラッグ&ドロップ',
  )
  expect(await zone.locator('[role="alert"]').count()).toBe(0)
  expect(errors).toEqual([])
  // The file is gone: the next visitor who is not signed in, who may be
  // someone else, is not shown its name.
  expect(await kept(page)).toBeNull()
  const visitor = await openPage(browser, env, PAGE, {
    context: before.page.context(),
  })
  await ready(visitor.page)
  expect(
    await visitor.page.locator(ZONE).getAttribute('data-picked'),
  ).toBeNull()
  expect(writes(visitor.exchanges)).toEqual([])
  await page.context().close()
})

test('F22-AC42: Given someone pressed "continue" and walked away at the login page, When another person signs in from the header in the same tab and opens the page, Then the file is not received in their name, and it is not kept for the next visitor', async () => {
  const session: { cookie?: string } = {}
  const { page, exchanges } = await pickSignedOut({
    // The sign-in goes nowhere: it is abandoned on the way to the login page.
    down: (_method, path) => path === '/login',
    get cookie() {
      return session.cookie
    },
  })
  await continueLink(page).click()
  await expect
    .poll(
      () => page.evaluate(() => sessionStorage.getItem('slide-drop-continue')),
      SETTLE,
    )
    .not.toBeNull()

  // Someone else signs in from the header, which lands on their slides.
  session.cookie = await signIn(env, 'alice')
  await page.goto(TEST_ORIGIN + PAGE)
  await ready(page)
  await expect.poll(() => kept(page), SETTLE).toBeNull()

  expect(writes(exchanges)).toEqual([])
  expect(await db.$count(decks)).toBe(0)
  expect(await page.locator(ZONE).getAttribute('data-busy')).toBeNull()
  await page.context().close()
})

test('F22-AC11: Given a kept file, When the page is opened signed in in another tab before "continue" is pressed, Then the file is forgotten there, and the sign-in comes back to the ordinary page with nothing sent', async () => {
  const first = await pickSignedOut({ signIn: () => signIn(env, 'alice') })
  const cookie = await signIn(env, 'alice')
  // Another tab of the same browser, already signed in: it has no mark,
  // and whoever is signed in there may not be who kept the file.
  const other = await openPage(browser, env, PAGE, {
    cookie,
    context: first.page.context(),
  })
  await ready(other.page)
  expect(writes(other.exchanges)).toEqual([])
  await expect.poll(() => kept(other.page), SETTLE).toBeNull()

  // Record every navigation of the tab before pressing "continue": the
  // sign-in can bounce through the login page and back faster than a wait
  // for the login URL can observe, and the tab already sits on the page to upload.
  const visited: string[] = []
  first.page.on('framenavigated', (frame) => {
    if (frame === first.page.mainFrame()) visited.push(frame.url())
  })
  await continueLink(first.page).click()
  await expect
    .poll(() => {
      const login = visited.findIndex((url) =>
        url.startsWith(`${TEST_ORIGIN}/login`),
      )
      return login >= 0 && visited.slice(login).includes(TEST_ORIGIN + PAGE)
    }, SETTLE)
    .toBe(true)
  await ready(first.page)

  const zone = first.page.locator(ZONE)
  expect(await zone.getAttribute('data-picked')).toBeNull()
  expect(await zone.getAttribute('data-busy')).toBeNull()
  expect(await zone.locator('[role="alert"]').count()).toBe(0)
  expect(writes(first.exchanges)).toEqual([])
  expect(await db.$count(decks)).toBe(0)
  await first.page.context().close()
})

test('F22-AC42: Given the upload after "continue" does not finish, When the author presses "Send again", Then the frame showed the reason with the file, and the same upload goes on to the slide\u2019s page', async () => {
  let failing = true
  const sending = Promise.withResolvers<void>()
  const { page, exchanges } = await pickSignedOut({
    signIn: () => signIn(env, 'alice'),
    controlTime: true,
    down: (method) => failing && method === 'PUT',
    hold: (method) =>
      !failing && method === 'PUT' ? sending.promise : undefined,
  })
  const stored = await kept(page)
  const zone = page.locator(ZONE)

  await continueLink(page).click()
  await expectUploadFailure(page, exchanges)
  // The file is shown with a way to send it again, not the way to sign in.
  expect(await zone.locator('[data-drop-title]').textContent()).toBe(
    '受け取れませんでした',
  )
  expect(await zone.locator('.drop-file').textContent()).toBe(
    'Kept Talk.html(1 KB)',
  )
  expect(await continueLink(page).isVisible()).toBe(false)
  // The address no longer carries the token of the sign-in.
  expect(page.url()).toBe(TEST_ORIGIN + PAGE)
  // It is held by the page only: the browser keeps it for nobody.
  expect(await kept(page)).toBeNull()

  failing = false
  await zone.getByRole('button', { name: 'もう一度送る' }).click()
  // While it is received, the kept file's block is out of the way.
  await expect.poll(() => zone.getAttribute('data-busy'), SETTLE).toBe('')
  expect(await zone.locator('.drop-picked').isVisible()).toBe(false)
  expect(await zone.getAttribute('data-picked')).toBeNull()
  sending.resolve()

  await page.waitForURL(`${TEST_ORIGIN}/@alice/kept-talk`, SETTLE)
  expect(
    await db
      .select({ state: deployments.state, key: deployments.idempotency_key })
      .from(deployments),
  ).toEqual([{ state: 'ready', key: `new:${OWNER_ID}:${stored?.attempt}` }])
  await page.context().close()
})

test('F22-AC42: Given the upload after "continue" does not finish, When the page is read again, Then the file is not sent a second time by itself, and is not kept for the next visitor', async () => {
  const { page, exchanges } = await pickSignedOut({
    signIn: () => signIn(env, 'alice'),
    controlTime: true,
    down: (method) => method === 'PUT',
  })

  await continueLink(page).click()
  await expectUploadFailure(page, exchanges)
  const sent = writes(exchanges).length

  await page.reload()
  await ready(page)

  expect(writes(exchanges)).toHaveLength(sent)
  expect(await kept(page)).toBeNull()
  expect(await page.locator(ZONE).getAttribute('data-picked')).toBeNull()
  await page.context().close()
})

test('Given an older stashed file and a delayed session, When a visitor drops a new file, Then the new file is the only one shown, kept and received after sign-in', async () => {
  const first = await pickSignedOut()
  const context = first.page.context()
  const answered = Promise.withResolvers<void>()
  try {
    const cookie = await signIn(env, 'alice')
    const visit = await openPage(browser, env, PAGE, {
      context,
      hold: (_method, path) =>
        path === '/api/session' ? answered.promise : undefined,
      signIn: async () => cookie,
    })
    const newer = {
      ...talk,
      name: 'New file.html',
      text: '<title>New file</title><p>new</p>',
    }
    await visit.page.locator(`${ZONE}[data-mounted]`).waitFor()
    await dropFiles(visit.page, ZONE, [newer])
    expect(await visit.page.locator(ZONE).getAttribute('data-busy')).toBe('')
    answered.resolve()
    await expect
      .poll(() => kept(visit.page), SETTLE)
      .toMatchObject({ name: newer.name })
    expect(await visit.page.locator('.drop-file').innerText()).toContain(
      newer.name,
    )
    expect(writes(visit.exchanges)).toEqual([])
    await continueLink(visit.page).click()
    await visit.page.waitForURL(TEST_ORIGIN + '/@alice/new-file', SETTLE)
    expect(await db.$count(decks)).toBe(1)
    expect(await kept(visit.page)).toBeNull()
  } finally {
    answered.resolve()
    await context.close()
  }
})

test('F22-AC9: Given the service has not answered yet who is signed in, When a visitor drops a file, Then nothing about the file is sent: it is kept and the frame asks to sign in', async () => {
  const answered = Promise.withResolvers<void>()
  const { page, exchanges } = await openPage(browser, env, PAGE, {
    hold: (_method, path) =>
      path === '/api/session' ? answered.promise : undefined,
  })
  await page.locator(`${ZONE}[data-mounted]`).waitFor(SETTLE)

  await dropFiles(page, ZONE, [talk])
  // While nobody knows who is here, the file waits in the page.
  expect(await page.locator(ZONE).getAttribute('data-busy')).toBe('')
  expect(writes(exchanges)).toEqual([])
  answered.resolve()

  await expect
    .poll(() => page.locator(ZONE).getAttribute('data-picked'), SETTLE)
    .toBe('')
  expect(writes(exchanges)).toEqual([])
  expect(await kept(page)).toMatchObject({ name: 'Kept Talk.html' })
  expect(await db.$count(decks)).toBe(0)
  await page.context().close()
})

test('F22-AC9: Given the service keeps failing to say who is signed in, When a signed-in author drops a file, Then nothing is sent or kept, and the frame says it could not check, not to sign in', async () => {
  const cookie = await signIn(env, 'alice')
  const { page, exchanges } = await openPage(browser, env, PAGE, {
    cookie,
    down: (_method, path) => path === '/api/session',
  })
  await ready(page)
  const zone = page.locator(ZONE)

  await dropFiles(page, ZONE, [talk])

  await expect
    .poll(() => zone.locator('[role="alert"]').textContent(), SETTLE)
    .toBe(
      'ログインしているかを確かめられませんでした。何も送っていません。しばらくしてから、もう一度お試しください。',
    )
  expect(await zone.getAttribute('data-picked')).toBeNull()
  expect(await continueLink(page).isVisible()).toBe(false)
  expect(await zone.locator('[data-drop-choose]').isVisible()).toBe(true)
  expect(writes(exchanges)).toEqual([])
  expect(await kept(page)).toBeNull()
  expect(await db.$count(decks)).toBe(0)
  await page.context().close()
})

test('F22-AC2: Given the service failed once to say who is signed in, When a signed-in author drops a file, Then it asks once more and receives the file', async () => {
  const cookie = await signIn(env, 'alice')
  let asked = 0
  const { page } = await openPage(browser, env, PAGE, {
    cookie,
    down: (_method, path) => path === '/api/session' && asked++ === 0,
  })
  await ready(page)

  await dropFiles(page, ZONE, [talk])

  await page.waitForURL(`${TEST_ORIGIN}/@alice/kept-talk`, SETTLE)
  expect(await db.$count(decks)).toBe(1)
  await page.context().close()
})

test('F22-AC42: Given a kept file and "continue" pressed, When the visitor comes back and the service fails to say who is signed in, Then nothing is sent and the frame says so; reading the page again receives the file', async () => {
  let failing = false
  const { page, exchanges } = await pickSignedOut({
    signIn: async () => {
      failing = true
      return signIn(env, 'alice')
    },
    down: (_method, path) => failing && path === '/api/session',
  })
  const zone = page.locator(ZONE)

  await continueLink(page).click()

  await expect
    .poll(() => zone.locator('[role="alert"]').textContent(), SETTLE)
    .toBe(
      'ログインしているかを確かめられませんでした。預かったファイルは、そのままです。しばらくしてから、ページを読み込み直してください。',
    )
  expect(await zone.getAttribute('data-picked')).toBeNull()
  expect(writes(exchanges)).toEqual([])
  expect(await kept(page)).toMatchObject({ name: 'Kept Talk.html' })

  failing = false
  await page.reload()

  await page.waitForURL(`${TEST_ORIGIN}/@alice/kept-talk`, SETTLE)
  expect(await db.$count(decks)).toBe(1)
  await page.context().close()
})

test('F22-AC11: Given no file is kept, When a signed-in author opens the top page, Then it is the ordinary top page: the smaller frame, nothing sent, no error', async () => {
  const cookie = await signIn(env, 'alice')

  const answered = Promise.withResolvers<void>()
  const { page, exchanges, errors } = await openPage(browser, env, '/', {
    cookie,
    hold: (_method, path) =>
      path === '/api/session' ? answered.promise : undefined,
  })
  const zone = page.locator(ZONE)
  const heightOf = () =>
    zone.evaluate((element) => element.getBoundingClientRect().height)
  await page.locator(`${ZONE}[data-mounted]`).waitFor()
  const first = await heightOf()
  answered.resolve()
  await ready(page)

  // It was the smaller one before the page knew who is here.
  expect(await heightOf()).toBe(first)
  expect(await zone.locator('[data-drop-title]').textContent()).toBe(
    'スライドをここにドロップ',
  )
  expect(await zone.getAttribute('data-picked')).toBeNull()
  expect(await zone.getAttribute('data-busy')).toBeNull()
  expect(await zone.locator('[role="alert"]').count()).toBe(0)
  expect(
    await zone.evaluate((element) =>
      element.classList.contains('drop-zone-large'),
    ),
  ).toBe(false)
  expect(writes(exchanges)).toEqual([])
  expect(errors).toEqual([])
  expect(await db.$count(decks)).toBe(0)
  await page.context().close()
})

test.each([
  ['kept more than 24 hours ago', { ageMs: 24 * 60 * 60 * 1000 + 1000 }],
  ['that is not a file at all', { broken: true }],
])(
  'F22-AC11: Given something %s in the browser\’s storage, When a signed-in author opens the page, Then nothing is sent, no error shows, and the storage is cleared',
  async (_name, stale) => {
    const first = await openPage(browser, env, PAGE)
    await ready(first.page)
    await first.page.evaluate(
      ({ ageMs, broken }) =>
        new Promise<void>((resolve) => {
          const opening = indexedDB.open('slide-drop', 1)
          opening.onupgradeneeded = () =>
            opening.result.createObjectStore('pending')
          opening.onsuccess = () => {
            const transaction = opening.result.transaction(
              'pending',
              'readwrite',
            )
            transaction.objectStore('pending').put(
              broken
                ? { file: 'talk.html', attempt: 1 }
                : {
                    file: new File(['<!doctype html>'], 'old.html'),
                    attempt: crypto.randomUUID(),
                    storedAt: Date.now() - (ageMs ?? 0),
                  },
              'drop',
            )
            transaction.oncomplete = () => resolve()
          }
        }),
      stale as { ageMs?: number; broken?: boolean },
    )
    await first.page.close()
    const cookie = await signIn(env, 'alice')

    const { page, exchanges, errors } = await openPage(browser, env, PAGE, {
      cookie,
      context: first.page.context(),
    })
    await ready(page)

    expect(writes(exchanges)).toEqual([])
    expect(errors).toEqual([])
    expect(await page.locator(`${ZONE} [role="alert"]`).count()).toBe(0)
    expect(await kept(page)).toBeNull()
    expect(await db.$count(decks)).toBe(0)
    await page.context().close()
  },
)

test('F22-AC12: Given a kept file, When the visitor presses "Choose another file", Then the file is forgotten and the frame is as it was', async () => {
  const { page, exchanges } = await pickSignedOut()
  const zone = page.locator(ZONE)

  await zone.getByRole('button', { name: '別のファイルにする' }).click()

  await expect.poll(() => zone.getAttribute('data-picked'), SETTLE).toBeNull()
  expect(await zone.locator('[data-drop-title]').textContent()).toBe(
    'ここにファイルをドラッグ&ドロップ',
  )
  expect(await zone.locator('[data-drop-note]').textContent()).toBe(
    'HTML(5 MB まで)か ZIP(展開して 10 MB、1 ファイル 5 MB まで)',
  )
  expect(await zone.locator('[data-drop-choose]').isVisible()).toBe(true)
  expect(await zone.locator('.drop-picked').isVisible()).toBe(false)
  expect(await kept(page)).toBeNull()
  expect(writes(exchanges)).toEqual([])
  // Coming back, even signed in, receives nothing.
  const cookie = await signIn(env, 'alice')
  const after = await openPage(browser, env, PAGE, {
    cookie,
    context: page.context(),
  })
  await ready(after.page)
  expect(writes(after.exchanges)).toEqual([])
  expect(await db.$count(decks)).toBe(0)
  await page.context().close()
})

test('Given a kept file, When the visitor comes back still signed out, Then the frame shows the kept file again and still sends nothing', async () => {
  const before = await pickSignedOut()
  await before.page.close()

  const { page, exchanges } = await openPage(browser, env, PAGE, {
    context: before.page.context(),
  })

  await expect
    .poll(() => page.locator(ZONE).getAttribute('data-picked'), SETTLE)
    .toBe('')
  expect(await page.locator(`${ZONE} .drop-file`).textContent()).toBe(
    'Kept Talk.html(1 KB)',
  )
  expect(writes(exchanges)).toEqual([])
  await page.context().close()
})

test('Given a kept file, When the visitor picks another, Then only the newer one is kept', async () => {
  const { page } = await pickSignedOut()

  await dropFiles(page, ZONE, [{ ...talk, name: 'Newer.html' }])

  await expect
    .poll(() => page.locator(`${ZONE} .drop-file`).textContent(), SETTLE)
    .toBe('Newer.html(1 KB)')
  expect(await kept(page)).toMatchObject({ name: 'Newer.html' })
  await page.context().close()
})

test('F22-AC6: Given a visitor who is not signed in, When they pick a file that would not be taken, Then the reason shows at once and nothing is kept', async () => {
  const { page, exchanges } = await openPage(browser, env, PAGE)
  await ready(page)

  await dropFiles(page, ZONE, [
    { name: 'talk.pdf', type: 'application/pdf', text: '%PDF' },
  ])

  await expect
    .poll(() => page.locator(`${ZONE} [role="alert"]`).textContent(), SETTLE)
    .toContain('HTML(.html)か zip のファイルを選んでください。')
  expect(await kept(page)).toBeNull()
  expect(writes(exchanges)).toEqual([])
  await page.context().close()
})

test('F22-AC40: Given a file kept by someone whose address is not invited, When they try to sign in, Then they are told the service is by invitation, they are not signed in, and the kept file is not sent', async () => {
  const before = await pickSignedOut()
  await before.page.close()
  // The sign-in a person outside the registration gets: no session.
  const refused = await signIn(env, 'stranger', {
    id: INVITED_ID,
    invited: false,
  })
  expect(refused).toBe('')
  const told = await server.fetch(new Request(`${TEST_ORIGIN}/login`), env)
  expect(await told.text()).toContain('招待制')

  // Back on the page to upload they are still a visitor.
  const { page, exchanges } = await openPage(browser, env, PAGE, {
    cookie: refused,
    context: before.page.context(),
  })
  await expect
    .poll(() => page.locator(ZONE).getAttribute('data-picked'), SETTLE)
    .toBe('')

  expect(writes([...before.exchanges, ...exchanges])).toEqual([])
  expect(await db.$count(decks)).toBe(0)
  expect(await db.$count(deployments)).toBe(0)
  await page.context().close()
})

test('Given an author whose session ended while the page was open, When they drop a file, Then it is kept for the next sign-in instead of being lost', async () => {
  const cookie = await signIn(env, 'alice')
  const { page } = await openPage(browser, env, PAGE, {
    cookie,
    signIn: () => signIn(env, 'alice'),
  })
  await ready(page)
  // The session ends on the service; the page still thinks it is signed in.
  await resetTables(database)

  await dropFiles(page, ZONE, [talk])

  await expect
    .poll(() => page.locator(ZONE).getAttribute('data-picked'), SETTLE)
    .toBe('')
  expect(await kept(page)).toMatchObject({ name: 'Kept Talk.html' })
  expect(await db.$count(decks)).toBe(0)
  const stored = await kept(page)
  await continueLink(page).click()
  await page.waitForURL(TEST_ORIGIN + '/@alice/kept-talk', SETTLE)
  expect(await db.$count(decks)).toBe(1)
  expect(
    await db
      .select({ state: deployments.state, key: deployments.idempotency_key })
      .from(deployments),
  ).toEqual([{ state: 'ready', key: `new:${OWNER_ID}:${stored?.attempt}` }])
  expect(await kept(page)).toBeNull()
  await page.context().close()
})

test.each(['expired', 'unrelated sign-in'] as const)(
  'F22-AC11: cleaning a saved file (%s) preserves a newer selection written while the old record is read',
  async (reason) => {
    const first = await pickSignedOut({ controlTime: true })
    if (reason === 'expired')
      await first.page.clock.fastForward(25 * 60 * 60 * 1000)
    const context = first.page.context()
    await context.addInitScript(() => {
      const get = IDBObjectStore.prototype.get
      IDBObjectStore.prototype.get = function (key) {
        const request = get.call(this, key)
        if (this.name !== 'pending' || key !== 'drop') return request
        IDBObjectStore.prototype.get = get
        // Queue another writer at the point when this visit has read the old file.
        request.addEventListener('success', () => {
          const write = this.transaction.db.transaction(this.name, 'readwrite')
          write.objectStore(this.name).put(
            {
              file: new File(['<title>New</title>'], 'new.html'),
              attempt: crypto.randomUUID(),
              storedAt: Date.now(),
            },
            key,
          )
          write.oncomplete = () => {
            document.body.dataset.laterFileSaved = ''
          }
        })
        return request
      }
    })
    const { page, exchanges } =
      reason === 'expired'
        ? first
        : await openPage(browser, env, PAGE, {
            context,
            cookie: await signIn(env, 'alice'),
          })
    if (reason === 'expired') await page.reload()
    await ready(page)
    await page.locator('body[data-later-file-saved]').waitFor(SETTLE)
    expect(await kept(page)).toMatchObject({ name: 'new.html' })
    expect(writes(exchanges)).toEqual([])
    await page.context().close()
  },
)
