import { afterAll, beforeAll, expect, test } from 'vitest'
import { chromium, type Browser } from 'playwright'
import { getPlatformProxy } from '../test-platform'
import { openPage } from '../drops/test-browser'
import { applyMigrations } from '../db/test-migrations'
import { openTestBrowser } from '../test-open-browser'
import {
  OWNER_ID,
  seedPublic,
  signIn,
  testEnv,
} from '../publication/test-support'
import { createStickyNote } from './store'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)
let browser: Browser
let cookie: string
beforeAll(async () => {
  await applyMigrations(env.DB)
  cookie = await signIn(env)
  await seedPublic(env.DB, 'demo', 1, 'Demo')
  await createStickyNote(env.DB, {
    id: 'list-look',
    userId: OWNER_ID,
    deck: {
      deckId: 'demo',
      slug: 'demo',
      title: 'Demo',
      authorHandle: 'author',
    },
    input: { note: 'Question', page: null, color: 'green' },
    now: 123,
  })
  await seedPublic(env.DB, 'demo-2', 1, 'Demo 2')
  await createStickyNote(env.DB, {
    id: 'list-look-2',
    userId: OWNER_ID,
    deck: {
      deckId: 'demo-2',
      slug: 'demo-2',
      title: 'Demo 2',
      authorHandle: 'author',
    },
    input: { note: 'Second', page: null, color: 'green' },
    now: 124,
  })
  browser = await openTestBrowser(chromium)
})
afterAll(async () => {
  await browser?.close()
  await platform.dispose()
})

test('F48-AC58 F48-AC70: Given a list note, when editing and resizing, then its fold follows the color and its preview stacks on mobile', async () => {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  })
  try {
    const { page } = await openPage(browser, env, '/my/sticky-notes', {
      context,
      cookie,
    })
    const entry = page.locator('.note-entry').first()
    const image = entry.locator('.note-image')
    const memo = entry.locator('button.note-memo')
    const textarea = entry.locator('textarea')
    const border = () => entry.evaluate((el) => getComputedStyle(el).border)
    const fold = () =>
      entry.evaluate((el) => getComputedStyle(el, '::after').backgroundImage)
    const normal = await entry.evaluate((el) => {
      const probe = document.createElement('span')
      el.appendChild(probe)
      probe.style.color = 'var(--border)'
      const color = getComputedStyle(probe).color
      probe.remove()
      return color
    })
    const frame = await border()
    expect(frame).toBe('1px solid ' + normal)
    expect(
      await entry.evaluate((el) => getComputedStyle(el, '::after').width),
    ).toBe('20px')
    expect((await image.boundingBox())?.width).toBe(208)
    const green = await fold()
    const day = entry.locator('time')
    const dayBox = async () => {
      const box = (await entry.boundingBox())!
      const at = (await day.boundingBox())!
      return {
        top: at.y - box.y,
        right: box.x + box.width - at.x - at.width,
      }
    }
    const viewingDay = await dayBox()
    await expect
      .poll(async () => {
        if (!(await textarea.isVisible())) await memo.press('Enter')
        return textarea.isVisible()
      })
      .toBe(true)
    expect(await border()).toBe(frame)
    expect(
      await textarea.evaluate((el) => [
        getComputedStyle(el).borderWidth,
        getComputedStyle(el).backgroundImage,
      ]),
    ).toEqual(['0px', 'none'])
    const actions = entry.locator('.note-actions-trigger')
    const beforeMenu = await entry.boundingBox()
    await actions.click()
    const menu = entry.getByRole('menu')
    const menuBox = (await menu.boundingBox())!
    const triggerBox = (await actions.boundingBox())!
    expect(await entry.boundingBox()).toEqual(beforeMenu)
    expect(menuBox.y).toBeCloseTo(triggerBox.y + triggerBox.height, 0)
    expect(menuBox.x + menuBox.width).toBeCloseTo(
      triggerBox.x + triggerBox.width,
      0,
    )
    expect(menuBox.width).toBe(248)
    await textarea.click()
    expect(await menu.isVisible()).toBe(false)
    expect(await actions.evaluate((el) => el === document.activeElement)).toBe(
      true,
    )
    await actions.click()
    const radio = (value: string) =>
      entry.locator('input[value="' + value + '"]')
    expect(green).toContain(
      await radio('green').evaluate(
        (el) => getComputedStyle(el).backgroundColor,
      ),
    )
    await radio('red').check()
    await expect
      .poll(fold)
      .toContain(
        await radio('red').evaluate(
          (el) => getComputedStyle(el).backgroundColor,
        ),
      )
    expect(await fold()).not.toBe(green)
    // F48-AC70: the saved status is at the right end of the row, not the middle.
    const status = entry.locator('.note-card [role=status]')
    await expect.poll(() => status.innerText()).not.toBe('')
    const row = (await entry.locator('.note-card-row').boundingBox())!
    const saved = (await status.boundingBox())!
    const button = (await actions.boundingBox())!
    expect(button.x - saved.x - saved.width).toBeCloseTo(8, 0)
    expect(
      Math.abs(button.x + button.width - (row.x + row.width)),
    ).toBeLessThan(2)
    // F48-AC61: the count shows past 90% of the limit and turns red at it.
    const count = entry.locator('.note-count')
    const countColor = () => count.evaluate((el) => getComputedStyle(el).color)
    await textarea.fill('あ'.repeat(270))
    await expect.poll(() => count.count()).toBe(0)
    await textarea.fill('あ'.repeat(271))
    await expect.poll(() => count.textContent()).toBe('271/300')
    const normalCount = await countColor()
    await textarea.fill('あ'.repeat(300))
    await expect.poll(() => count.textContent()).toBe('300/300')
    expect(await countColor()).not.toBe(normalCount)
    expect(await countColor()).toBe(
      await entry.evaluate((el) => {
        const probe = document.createElement('span')
        el.appendChild(probe)
        probe.style.color = 'var(--destructive)'
        const color = getComputedStyle(probe).color
        probe.remove()
        return color
      }),
    )
    // F48-AC70: a memo that cannot be saved holds the note open until it can.
    await textarea.fill('あ'.repeat(301))
    await expect
      .poll(() => entry.locator('.note-card [role=alert]').textContent())
      .toContain('300')
    await page.mouse.click(2, 790)
    await page.waitForTimeout(300)
    expect(await textarea.isVisible()).toBe(true)
    await textarea.fill('Question')
    expect(await entry.locator('.note-close').count()).toBe(0)
    // The day stays at the top right, where a close button would have been.
    const editingDay = await dayBox()
    expect(editingDay).toEqual(viewingDay)
    expect(editingDay.top).toBeGreaterThanOrEqual(14)
    expect(editingDay.top).toBeLessThanOrEqual(24)
    expect(editingDay.right).toBeGreaterThanOrEqual(14)
    expect(editingDay.right).toBeLessThanOrEqual(24)
    expect((await textarea.boundingBox())!.height).toBeGreaterThanOrEqual(100)
    expect((await entry.boundingBox())!.width).toBeGreaterThan(800)
    // A press outside the note ends editing; no button is needed.
    await page.mouse.click(2, 790)
    await expect.poll(() => memo.isVisible()).toBe(true)
    await expect.poll(() => textarea.isVisible()).toBe(false)
    // Pressing another note's memo below the open one opens it on the first
    // press: the open note must not shrink under the pointer before the click.
    const below = page.locator('.note-entry').nth(1)
    await memo.click()
    await expect.poll(() => textarea.isVisible()).toBe(true)
    await below.locator('button.note-memo').click()
    await expect.poll(() => below.locator('textarea').isVisible()).toBe(true)
    await expect.poll(() => textarea.isVisible()).toBe(false)
    await page.mouse.click(2, 790)
    await expect.poll(() => below.locator('textarea').isVisible()).toBe(false)
    await page.setViewportSize({ width: 390, height: 800 })
    const contentWidth = await entry.evaluate(
      (el) =>
        el.clientWidth -
        parseFloat(getComputedStyle(el).paddingLeft) -
        parseFloat(getComputedStyle(el).paddingRight),
    )
    const preview = (await image.boundingBox())!
    expect(Math.abs(preview.width - contentWidth)).toBeLessThanOrEqual(1)
    expect((await memo.boundingBox())!.y).toBeGreaterThanOrEqual(
      preview.y + preview.height,
    )
    // Editing on a phone: the memo field sits under the image, not over it.
    await memo.click()
    await expect.poll(() => textarea.isVisible()).toBe(true)
    expect((await textarea.boundingBox())!.y).toBeGreaterThanOrEqual(
      preview.y + preview.height,
    )
  } finally {
    await context.close()
  }
})
