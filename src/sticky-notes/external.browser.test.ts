import { afterAll, beforeAll, expect, test } from 'vitest'
import {
  chromium,
  firefox,
  webkit,
  type Browser,
  type Locator,
  type Page,
} from 'playwright'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { addExternalTalk } from '../communities/external-talk-store'
import { seedCommunity } from '../communities/test-communities'
import { applyMigrations } from '../db/test-migrations'
import { openTestBrowser } from '../test-open-browser'
import {
  OWNER_ID,
  signIn,
  testEnv,
  TEST_ORIGIN,
} from '../publication/test-support'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)
let browser: Browser
let cookie: string
beforeAll(async () => {
  await applyMigrations(env.DB)
  cookie = await signIn(env)
  await seedCommunity(env.DB, {
    id: 1,
    handle: 'conf',
    links: ['https://events.openwebconf.org/'],
  })
  await addExternalTalk(env.DB, {
    communityId: 1,
    addedBy: OWNER_ID,
    now: 20,
    meetingUrl: 'https://events.openwebconf.org/day',
    url: 'https://slides.example.org/talk',
    title: 'Organizer title',
    presenter: '🦊 Guest speaker',
    playerUrl: null,
  })
  browser = await openTestBrowser(
    { chromium, firefox, webkit }[process.env.BROWSER ?? 'chromium'] ??
      chromium,
  )
})
afterAll(async () => {
  await browser?.close()
  await platform.dispose()
})

// A link pressed while BarefootJS attaches its handlers can be replaced under
// the pointer. Press once and give the navigation time to finish: pressing
// again at once would cancel the one in flight on a slow runner.
async function follow(page: Page, link: Locator, url: string) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    await link.click({ timeout: 5_000 }).catch(() => {})
    const arrived = await page
      .waitForURL(url, { timeout: 8_000 })
      .then(() => true)
      .catch(() => false)
    if (arrived) return
  }
  expect(page.url(), `Following ${link}`).toBe(url)
}

// Server-rendered buttons can receive input before BarefootJS attaches handlers.
async function openControl(trigger: Locator, opened: Locator) {
  expect(await opened.isVisible()).toBe(false)
  await expect
    .poll(
      async () => {
        if (!(await opened.isVisible())) await trigger.click()
        return opened.isVisible()
      },
      { timeout: 10_000, message: `Opening ${opened} with ${trigger}` },
    )
    .toBe(true)
}

test('F48-AC105, F54-AC5: Given a signed-in reader on an external slide, when they stick a note then it stands beside the slide, and can be edited, deleted and restored', async () => {
  const page = await browser.newPage({ locale: 'ja-JP' })
  page.setDefaultTimeout(10_000)
  try {
    await page.route('**/*', async (route) => {
      const req = route.request()
      const url = new URL(req.url())
      if (url.origin !== TEST_ORIGIN) return route.abort()
      const headers = await req.allHeaders()
      headers.cookie = cookie
      if (req.resourceType() === 'script') delete headers.origin
      const response = await server.fetch(
        new Request(url, {
          method: req.method(),
          headers,
          body: req.postData(),
          redirect: 'manual',
        }),
        env,
      )
      await route.fulfill({
        status: response.status,
        headers: Object.fromEntries(response.headers),
        body: Buffer.from(await response.arrayBuffer()),
      })
    })
    const width = Number(process.env.WIDTH ?? 1280)
    await page.setViewportSize({ width, height: 800 })
    await page.goto(TEST_ORIGIN + '/view/slides.example.org/talk')
    await openControl(
      page.locator('.sticky-trigger'),
      page.locator('dialog[open]'),
    )
    // The memo stays disabled until the reader's existing note has loaded.
    await page.locator('dialog[open] textarea:not([disabled])').waitFor()
    await page.locator('dialog[open] .note-actions-trigger').click()
    expect(
      await page.locator('dialog[open]').getByRole('menuitem').count(),
    ).toBe(0)
    await page.getByRole('radio', { name: '緑' }).check({ force: true })
    await page.locator('dialog[open] textarea').fill('Ask about the demo')
    await page
      .locator('.sticky-control [role=status]')
      .filter({ hasText: '保存しました' })
      .waitFor({ state: 'attached' })
    await page.getByRole('button', { name: '閉じる', exact: true }).click()
    const trigger = page.locator('.sticky-trigger')
    const beside = page.locator('.papers > li')
    await beside.filter({ hasText: 'Ask about the demo' }).waitFor()
    if (process.env.SHOT)
      await page.screenshot({
        path: process.env.SHOT.replace('.png', '-viewer.png'),
      })
    expect(
      await page.getByRole('button', { name: /ページを表示/ }).count(),
    ).toBe(0)
    const notes = await page.evaluate(async () => {
      const key = 'https://slides.example.org/talk'
      const r = await fetch(
        '/api/sticky-notes/external?key=' + encodeURIComponent(key),
      )
      return (await r.json()) as { notes: { note: string; color: string }[] }
    })
    expect(notes.notes).toHaveLength(1)
    expect(notes.notes[0]).toMatchObject({
      note: 'Ask about the demo',
      color: 'green',
    })
    // The activity shows it, and its cover leads back to the slide.
    await page.goto(TEST_ORIGIN + '/my/activity?kind=notes')
    await page.getByRole('button', { name: 'Ask about the demo' }).waitFor()
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
    await follow(
      page,
      page.locator('.day a[href^="/view/"]'),
      TEST_ORIGIN + '/view/slides.example.org/talk',
    )
    const dialog = page.locator('dialog[open]')
    const memoField = dialog.locator('textarea:not([disabled])')
    await beside.waitFor()
    await openControl(trigger, dialog)
    await memoField.waitFor()
    expect(await memoField.inputValue()).toBe('Ask about the demo')
    const revised = page.waitForResponse(
      (response) => response.request().method() === 'PATCH' && response.ok(),
    )
    await memoField.fill('Revised demo memo')
    await revised
    await beside.filter({ hasText: 'Revised demo memo' }).waitFor()
    await dialog.locator('.note-actions-trigger').click()
    await dialog.getByRole('menuitem', { name: '付箋を削除' }).click()
    await beside.waitFor({ state: 'detached' })
    await page.getByRole('button', { name: '元に戻す' }).click()
    await beside.waitFor()
    await openControl(trigger, dialog)
    await memoField.waitFor()
    expect(await memoField.inputValue()).toBe('Revised demo memo')
    await dialog.locator('.note-actions-trigger').click()
    const deleted = page.waitForResponse(
      (response) => response.request().method() === 'DELETE' && response.ok(),
    )
    await dialog.getByRole('menuitem', { name: '付箋を削除' }).click()
    await page.getByRole('button', { name: '元に戻す' }).waitFor()
    await deleted
    await page
      .getByRole('button', { name: '元に戻す' })
      .waitFor({ state: 'hidden' })
    expect(await beside.count()).toBe(0)
    await page.reload()
    await trigger.waitFor()
    expect(await beside.count()).toBe(0)
  } finally {
    await page.close()
  }
}, 90_000)
