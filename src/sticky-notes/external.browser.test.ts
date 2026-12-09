import { afterAll, beforeAll, expect, test } from 'vitest'
import {
  chromium,
  firefox,
  webkit,
  type Browser,
  type Locator,
  type Page,
} from 'playwright'
import { getPlatformProxy } from 'wrangler'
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
async function openControl(trigger: Locator, opened: Locator, key?: string) {
  expect(await opened.isVisible()).toBe(false)
  await expect
    .poll(
      async () => {
        if (!(await opened.isVisible())) {
          if (key) await trigger.press(key)
          else await trigger.click()
        }
        return opened.isVisible()
      },
      { timeout: 10_000, message: `Opening ${opened} with ${trigger}` },
    )
    .toBe(true)
}

test('F48-AC14/15/24/49/52/53/55/56/57: Given a signed-in reader on an external slide, when they stick a note then it is listed, editable and deleted', async () => {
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
    const list = page.locator('.viewer-sticky-notes details, details').filter({
      hasText: 'Ask about the demo',
    })
    await list.locator('summary').click()
    expect(await page.getByText('Ask about the demo').count()).toBeGreaterThan(
      0,
    )
    if (process.env.SHOT)
      await page.screenshot({
        path: process.env.SHOT.replace('.png', '-viewer.png'),
      })
    expect(await list.getByText('ページなし · 緑').isVisible()).toBe(true)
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
    // The account's list shows it, with a link back to the slide.
    await page.goto(TEST_ORIGIN + '/my/sticky-notes')
    await page.getByText('Ask about the demo').waitFor()
    const link = page.locator('a[href^="/view/"]').first()
    expect(await link.count()).toBe(1)
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
    for (const phoneWidth of [320, 375]) {
      await page.setViewportSize({ width: phoneWidth, height: 800 })
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(phoneWidth)
    }
    expect(
      await page.locator('.note-slide .card-author-face').textContent(),
    ).toBe('🦊')
    const sort = page.getByRole('button', { name: '並び: スライドごと' })
    const selected = page.getByRole('menuitemradio', { checked: true })
    await openControl(sort, selected, 'ArrowDown')
    await page.waitForFunction(
      () => document.activeElement?.getAttribute('aria-checked') === 'true',
    )
    expect(await selected.textContent()).toContain('スライドごと')
    await selected.press('Escape')
    expect(await sort.evaluate((el) => el === document.activeElement)).toBe(
      true,
    )
    await sort.press('Space')
    await selected.press('Tab')
    expect(await page.getByRole('menu').count()).toBe(0)
    await sort.press('Enter')
    await selected.press('End')
    expect(await page.locator(':focus').textContent()).toContain('色ごと')
    await page.keyboard.press('Home')
    expect(await selected.evaluate((el) => el === document.activeElement)).toBe(
      true,
    )
    await page.getByRole('heading', { level: 1 }).click()
    expect(await page.getByRole('menu').count()).toBe(0)
    expect(await sort.evaluate((el) => el === document.activeElement)).toBe(
      false,
    )
    await sort.press('Enter')
    await selected.press('ArrowDown')
    await page.keyboard.press('Space')
    await page.waitForURL('**/my/sticky-notes?arrange=newest')
    await page.getByRole('link', { name: '緑', exact: true }).click()
    // The search below must start on the filtered page, not the one being left.
    await page.waitForURL('**/my/sticky-notes?arrange=newest&color=green')
    const field = page.getByRole('searchbox')
    await openControl(
      page.getByRole('button', { name: 'メモ・題名・作者で探す' }),
      field,
    )
    expect(
      await page.getByRole('heading', { level: 1, name: '付箋' }).count(),
    ).toBe(1)
    // Handlers attached late can reset the search state: open again if so.
    await expect
      .poll(
        async () => {
          try {
            if (!(await field.isVisible()))
              await page
                .getByRole('button', { name: 'メモ・題名・作者で探す' })
                .click({ timeout: 2_000 })
            await field.fill('unmatched', { timeout: 2_000 })
            return true
          } catch {
            return false
          }
        },
        { timeout: 10_000, message: 'Typing into the search field' },
      )
      .toBe(true)
    expect(
      await page.getByText('Ask about the demo', { exact: true }).isVisible(),
    ).toBe(true)
    await field.press('Enter')
    await page
      .getByText('「unmatched」を含む付箋はありません。', { exact: false })
      .waitFor()
    await page.reload()
    expect(await field.inputValue()).toBe('unmatched')
    await follow(
      page,
      page.getByRole('link', { name: '検索を閉じる' }),
      TEST_ORIGIN + '/my/sticky-notes?arrange=newest&color=green',
    )
    const listUrl = page.url()
    const row = page.locator('.note-entry')
    const edit = row.getByRole('button', { name: /メモを編集/ })
    const memo = row.getByRole('textbox', { name: 'メモ' })
    await openControl(edit, memo, 'Enter')
    await page.waitForFunction(
      () => document.activeElement?.tagName === 'TEXTAREA',
    )
    expect(await memo.inputValue()).toBe('Ask about the demo')
    expect(page.url()).toBe(listUrl)
    for (const phoneWidth of [320, 375]) {
      await page.setViewportSize({ width: phoneWidth, height: 800 })
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(phoneWidth)
    }
    const patch = () =>
      page.waitForResponse(
        (response) =>
          response.request().method() === 'PATCH' &&
          response.url().includes('/api/sticky-notes/'),
      )
    for (const event of ['visibilitychange', 'pagehide'] as const) {
      const textPatch = patch()
      const draft = event === 'pagehide' ? 'Revised demo memo' : 'Hidden draft'
      const keepalive = await memo.evaluate(
        (el, { event, draft }) => {
          const textarea = el as HTMLTextAreaElement
          textarea.value = draft
          textarea.dispatchEvent(new Event('input', { bubbles: true }))
          const fetch = window.fetch
          let sent = false
          window.fetch = (input, init) => {
            sent = init?.method === 'PATCH' && init.keepalive === true
            return fetch(input, init)
          }
          try {
            if (event === 'pagehide') window.dispatchEvent(new Event(event))
            else {
              Object.defineProperty(document, 'visibilityState', {
                configurable: true,
                value: 'hidden',
              })
              document.dispatchEvent(new Event(event))
            }
            return sent
          } finally {
            Reflect.deleteProperty(document, 'visibilityState')
            window.fetch = fetch
          }
        },
        { event, draft },
      )
      expect(keepalive).toBe(true)
      expect((await textPatch).ok()).toBe(true)
      await row.locator('[role=status]', { hasText: /\S/ }).waitFor()
    }
    const colorPatch = patch()
    const actions = row.locator('.note-actions-trigger')
    await actions.click()
    await row.getByRole('radio', { name: '赤' }).check()
    const colorResponse = await colorPatch
    expect(colorResponse.ok()).toBe(true)
    expect(colorResponse.request().postDataJSON()).toEqual({ color: 'red' })
    await actions.press('Escape')
    await edit.waitFor()
    expect(await edit.textContent()).toContain('Revised demo memo')
    await edit.click()
    expect(await row.getByRole('status').textContent()).toBe('')
    await memo.press('Escape')
    expect(await row.getAttribute('class')).toContain('note-red')
    // Wait for the navigation, or the reload below can cancel it.
    await follow(
      page,
      page.getByRole('link', { name: 'すべて', exact: true }),
      TEST_ORIGIN + '/my/sticky-notes?arrange=newest',
    )
    await page.reload()
    await openControl(edit, memo)
    expect(await memo.inputValue()).toBe('Revised demo memo')
    await actions.click()
    expect(await row.getByRole('radio', { name: '赤' }).isChecked()).toBe(true)
    await page.keyboard.press('Escape')
    // The list has no close button; pressing outside the note ends editing.
    await page.getByRole('heading', { level: 1 }).click()
    await edit.waitFor()
    const revisedList = page
      .locator('details')
      .filter({ hasText: 'Revised demo memo' })
    await page.locator('.note-image').click()
    await page.waitForURL('**/view/slides.example.org/talk')
    // The dialog and the external list share the pending deletion.
    await revisedList.locator('summary').waitFor()
    await openControl(
      page.locator('.sticky-trigger'),
      page.locator('dialog[open]'),
    )
    await page.locator('dialog[open] textarea:not([disabled])').waitFor()
    await page.locator('dialog[open] .note-actions-trigger').click()
    await page.getByRole('menuitem', { name: '付箋を削除' }).click()
    await revisedList.locator('summary').waitFor({ state: 'hidden' })
    await page.getByRole('button', { name: '元に戻す' }).click()
    // Delete the restored note from the slide's own list.
    await revisedList.locator('summary').waitFor()
    await revisedList.locator('summary').click()
    // F48-AC61: the edit form on the slide's own list shows the count, too.
    await page.getByRole('button', { name: /直す/ }).first().click()
    const form = page.locator('.viewer-sticky-notes form')
    const count = form.locator('.note-count')
    await form.locator('textarea').fill('あ'.repeat(270))
    await expect.poll(() => count.count()).toBe(0)
    await form.locator('textarea').fill('あ'.repeat(271))
    await expect.poll(() => count.textContent()).toBe('271/300')
    // The count's text stays at the right end, under the memo's right edge
    // (its box spans the row either way, so the text itself is measured).
    const memoBox = (await form.locator('textarea').boundingBox())!
    const textRight = await count.evaluate((el) => {
      const range = document.createRange()
      range.selectNodeContents(el)
      return range.getBoundingClientRect().right
    })
    expect(Math.abs(textRight - (memoBox.x + memoBox.width))).toBeLessThan(2)
    await form.locator('textarea').fill('あ'.repeat(300))
    await expect.poll(() => count.textContent()).toBe('300/300')
    await expect
      .poll(() => count.getAttribute('class'))
      .toContain('note-count-full')
    await page.getByRole('button', { name: /削除/ }).first().click()
    await page.waitForFunction(
      () => !document.body.innerText.includes('Revised demo memo'),
    )
    const dialog = page.locator('dialog[open]')
    await openControl(page.locator('.sticky-trigger'), dialog)
    await dialog.locator('textarea:not([disabled])').fill('Commit this note')
    await dialog.getByText('保存しました').waitFor()
    await dialog.locator('.note-actions-trigger').click()
    await page
      .locator('.viewer-sticky-notes li', { hasText: 'Commit this note' })
      .waitFor({ state: 'attached' })
    const refreshed = page.waitForResponse(
      (response) =>
        response.request().method() === 'GET' &&
        response.url().includes('/api/sticky-notes/external?') &&
        response.ok(),
    )
    await dialog.getByRole('menuitem', { name: '付箋を削除' }).click()
    await page.getByRole('button', { name: '元に戻す' }).waitFor()
    await page.locator('.viewer-sticky-notes li').waitFor({ state: 'detached' })
    await page
      .getByRole('button', { name: '元に戻す' })
      .waitFor({ state: 'hidden' })
    expect(await (await refreshed).json()).toMatchObject({ notes: [] })
    expect(await page.locator('.viewer-sticky-notes li').count()).toBe(0)
  } finally {
    await page.close()
  }
}, 90_000)
