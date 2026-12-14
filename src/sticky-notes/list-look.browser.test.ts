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

test('F48-AC75 F48-AC85 F48-AC77 F48-AC78 F48-AC58 F48-AC79: Given a list note, when editing and resizing, then its fold follows the color and its preview stacks on mobile', async () => {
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
    const actions = entry.locator('.note-actions-trigger')
    const initial = (await actions.boundingBox())!
    const card = (await entry.boundingBox())!
    expect(initial.width).toBeGreaterThanOrEqual(44)
    expect(initial.height).toBeGreaterThanOrEqual(44)
    // The drawn circle is smaller than the press area: the fill stops at the
    // content box, which is the press area less the padding.
    expect(
      await actions.evaluate((el) => {
        const style = getComputedStyle(el)
        return [
          style.backgroundClip,
          el.clientWidth -
            parseFloat(style.paddingLeft) -
            parseFloat(style.paddingRight),
        ]
      }),
    ).toEqual(['content-box', 36])
    expect(initial.y - card.y).toBeCloseTo(5, 0)
    expect(card.x + card.width - initial.x - initial.width).toBeCloseTo(5, 0)
    await actions.click()
    expect(await textarea.isVisible()).toBe(false)
    await entry
      .getByRole('menuitem', { name: /Edit text|テキストを編集/ })
      .click()
    await expect
      .poll(() => textarea.evaluate((el) => el === document.activeElement))
      .toBe(true)
    expect(
      await textarea.evaluate((el: HTMLTextAreaElement) => [
        el.selectionStart,
        el.selectionEnd,
      ]),
    ).toEqual(Array(2).fill((await textarea.inputValue()).length))
    expect(await entry.getByRole('menu').isVisible()).toBe(false)
    expect(await actions.boundingBox()).toEqual(initial)
    expect(await border()).toBe(frame)
    expect(
      await textarea.evaluate((el) => [
        getComputedStyle(el).borderWidth,
        getComputedStyle(el).backgroundImage,
      ]),
    ).toEqual(['0px', 'none'])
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
    // F48-AC79: the saved status is at the right end of the row, not the middle.
    const status = entry.locator('.note-card [role=status]')
    await expect.poll(() => status.innerText()).not.toBe('')
    const row = (await entry.locator('.note-card-row').boundingBox())!
    const saved = (await status.boundingBox())!
    expect(Math.abs(saved.x + saved.width - row.x - row.width)).toBeLessThan(2)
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
    // F48-AC79: a memo that cannot be saved holds the note open until it can.
    await textarea.fill('あ'.repeat(301))
    await expect
      .poll(() => entry.locator('.note-card [role=alert]').textContent())
      .toContain('300')
    await page.mouse.click(2, 790)
    await page.waitForTimeout(300)
    expect(await textarea.isVisible()).toBe(true)
    await textarea.fill('Question')
    expect(await entry.locator('.note-close').count()).toBe(0)
    // The day stays outside the frame throughout editing.
    const editingDay = await dayBox()
    expect(editingDay).toEqual(viewingDay)
    const date = (await day.boundingBox())!
    expect(date.x).toBeGreaterThan(card.x + card.width)
    // F48-AC85: the frame and its days together reach the rule above (the
    // list's right edge): the widest day on the page ends there, with only
    // its own slack left over, and every frame has the same width.
    const list = (await page.locator('.notes-list').boundingBox())!
    const dayRights = await page
      .locator('.note-entry time')
      .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().right))
    const spare = list.x + list.width - Math.max(...dayRights)
    // A font a little wider than the estimate may push the day 2px past it.
    expect(spare).toBeGreaterThanOrEqual(-2)
    expect(spare).toBeLessThan(16)
    const frameRights = await page
      .locator('.note-entry')
      .evaluateAll((els) =>
        els.map((el) => Math.round(el.getBoundingClientRect().right)),
      )
    expect(new Set(frameRights).size).toBe(1)
    expect(date.y + date.height / 2).toBeCloseTo(
      initial.y + initial.height / 2,
      0,
    )
    expect((await textarea.boundingBox())!.height).toBeGreaterThanOrEqual(100)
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
    await memo.click()
    for (const width of [800, 801]) {
      await page.setViewportSize({ width, height: 800 })
      expect(
        await textarea.evaluate((el) => el.getBoundingClientRect().width),
      ).toBeGreaterThanOrEqual(300)
      const box = (await entry.boundingBox())!
      const date = (await day.boundingBox())!
      if (width === 800) {
        expect(date.y + date.height).toBeLessThan(box.y)
        expect(date.x + date.width).toBeCloseTo(box.x + box.width - 1, 0)
        // The narrow layout takes back the room beside the frame.
        const rule = (await page.locator('.notes-list').boundingBox())!
        expect(box.x + box.width).toBeCloseTo(rule.x + rule.width, 0)
      } else {
        expect(date.x).toBeGreaterThan(box.x + box.width)
        const trigger = (await actions.boundingBox())!
        expect(date.y + date.height / 2).toBeCloseTo(
          trigger.y + trigger.height / 2,
          0,
        )
      }
    }
    await textarea.press('Escape')
    await page.setViewportSize({ width: 390, height: 800 })
    const mobileViewingDay = await dayBox()
    const mobileDate = (await day.boundingBox())!
    const mobileCard = (await entry.boundingBox())!
    expect(mobileDate.y + mobileDate.height).toBeLessThan(mobileCard.y)
    expect(
      Math.abs(
        mobileDate.x + mobileDate.width - mobileCard.x - mobileCard.width,
      ),
    ).toBeLessThan(2)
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
    expect(await dayBox()).toEqual(mobileViewingDay)
    expect((await textarea.boundingBox())!.y).toBeGreaterThanOrEqual(
      preview.y + preview.height,
    )
  } finally {
    await context.close()
  }
})

test('F48-AC77 F48-AC78: the preview menu can reopen the editor by keyboard and delete and restore the note', async () => {
  const context = await browser.newContext()
  try {
    const { page } = await openPage(
      browser,
      env,
      '/my/sticky-notes?arrange=slide',
      { context, cookie, controlTime: true },
    )
    // The test above saves its note, so this one cannot look a note up by the
    // memo it was seeded with: it takes the first note of the list instead.
    const entry = page.locator('.note-entry').first()
    const trigger = entry.locator('.note-actions-trigger')
    const textarea = entry.locator('textarea')
    const edit = entry.getByRole('menuitem', {
      name: /Edit text|テキストを編集/,
    })
    await trigger.click()
    await edit.click()
    await textarea.press('Escape')
    await trigger.press('Enter')
    await edit.press('Escape')
    expect(await entry.getByRole('menu').isVisible()).toBe(false)
    expect(await trigger.evaluate((el) => el === document.activeElement)).toBe(
      true,
    )
    await trigger.press('Enter')
    await edit.press('Enter')
    await expect
      .poll(() => textarea.evaluate((el) => el === document.activeElement))
      .toBe(true)
    await textarea.press('Escape')
    await trigger.click()
    await entry
      .getByRole('menuitem', { name: /Delete note|付箋を削除/ })
      .click()
    await expect.poll(() => entry.isVisible()).toBe(false)
    await page.getByRole('button', { name: /Undo|元に戻す/ }).click()
    await expect
      .poll(() => entry.locator('button.note-memo').isVisible())
      .toBe(true)
  } finally {
    await context.close()
  }
})
