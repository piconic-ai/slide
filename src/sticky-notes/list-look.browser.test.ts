import { afterAll, beforeAll, expect, test } from 'vitest'
import { chromium, type Browser, type Page } from 'playwright'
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

const LONG = 'A memo of more than forty characters, which takes two cells.'
const CUT = 'い'.repeat(200)
const WHOLE = 'あ'.repeat(300)
/** The notes on each slide, the last slide having the newest. Nobody can read "gone". */
const NOTES = {
  gone: [WHOLE],
  alone: ['Only one'],
  several: ['First', 'Second', 'Third', 'Fourth', 'Fifth'],
  long: [LONG, CUT],
}

beforeAll(async () => {
  await applyMigrations(env.DB)
  cookie = await signIn(env)
  let now = 100
  for (const [deckId, notes] of Object.entries(NOTES)) {
    if (deckId !== 'gone') await seedPublic(env.DB, deckId, 1, `Deck ${deckId}`)
    for (const [i, note] of notes.entries())
      await createStickyNote(env.DB, {
        id: `${deckId}-${i}`,
        userId: OWNER_ID,
        deck: {
          deckId,
          slug: deckId,
          title: `Deck ${deckId}`,
          authorHandle: 'author',
        },
        input: { note, page: i + 1, color: 'green' },
        now: now++,
      })
  }
  browser = await openTestBrowser(chromium)
})
afterAll(async () => {
  await browser?.close()
  await platform.dispose()
})

/** Gives the page another width, and waits until it has answered to it. */
async function widen(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 })
  await page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      ),
  )
}

/** Every cell of the flow as it is seen: line by line, and in a line from the left. */
const cells = (page: Page) =>
  page.locator('.note-flow').evaluate((flow) =>
    [...flow.querySelectorAll('.note-head, .note-entry')]
      .map((cell) => {
        const { left, top, width, right, bottom } = cell.getBoundingClientRect()
        const says =
          cell.querySelector('a.slide')?.getAttribute('aria-label') ??
          cell.querySelector('.note-memo > span')?.textContent ??
          cell.querySelector('h2 > .visually-hidden')?.textContent
        return {
          says,
          left: Math.round(left),
          top: Math.round(top + scrollY),
          width: Math.round(width),
          right: Math.round(right),
          bottom: Math.round(bottom + scrollY),
        }
      })
      .sort((a, b) => a.top - b.top || a.left - b.left),
  )

test('F48-AC93 F48-AC94 F48-AC96: Given slides with several notes, one, a long one and one on slides that are gone, When the list opens at any width, Then each cover stands once before its notes, the notes are white, the long ones take the room of two and are cut after five lines, and the one that cannot be opened is whole', async () => {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  })
  try {
    const { page } = await openPage(browser, env, '/my/sticky-notes', {
      context,
      cookie,
    })
    const order = [
      'Deck long',
      LONG,
      CUT,
      'Deck several',
      ...NOTES.several,
      'Deck alone',
      'Only one',
      'Deck gone',
      WHOLE,
    ]
    for (const [width, columns] of [
      [1280, 7],
      [390, 3],
      [320, 2],
    ] as const) {
      await widen(page, width)
      const all = await cells(page)
      expect(all.map(({ says }) => says)).toEqual(order)
      const [cover, long] = all
      expect(new Set(all.map(({ left }) => left)).size).toBe(columns)
      // Two to a row, it would leave the place beside its cover empty.
      const room = columns === 2 ? 1 : 2
      expect(long!.width).toBeGreaterThanOrEqual(cover!.width * room)
      expect(long!.width).toBeLessThan(cover!.width * room + 12)
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(width)
      // What is cut can be opened, which the note on slides that are gone cannot.
      const cut = await page.locator('.note-memo > span').evaluateAll((memos) =>
        memos
          .filter((memo) => memo.scrollHeight > memo.clientHeight + 1)
          .map((memo) => ({
            opens: memo.closest('button') !== null,
            lines:
              memo.clientHeight / parseFloat(getComputedStyle(memo).lineHeight),
          })),
      )
      expect(cut.length).toBeGreaterThan(0)
      for (const { opens, lines } of cut) {
        expect(opens).toBe(true)
        expect(lines).toBeCloseTo(5, 1)
      }
    }

    // A note has its color at one corner, and none elsewhere.
    const notes = await page.locator('.note-entry').evaluateAll((entries) =>
      entries.map((entry) => ({
        ground: getComputedStyle(entry).backgroundColor,
        fold: getComputedStyle(entry, '::after').backgroundImage,
        color: (entry as HTMLElement).dataset.color!,
      })),
    )
    const colors = () =>
      page
        .locator('.note-chip[data-color]')
        .evaluateAll((all) =>
          all.map((el) => getComputedStyle(el, '::before').backgroundColor),
        )
    const names = await page
      .locator('.note-chip[data-color]')
      .evaluateAll((all) => all.map((el) => (el as HTMLElement).dataset.color))
    const shades = await colors()
    expect(notes).toHaveLength(order.length - 4)
    for (const { ground, fold, color } of notes) {
      expect(ground).toBe('rgb(255, 255, 255)')
      expect(fold).toContain(shades[names.indexOf(color)]!)
    }

    const chips = await page
      .locator('.note-chip')
      .evaluateAll((all) =>
        all.map((el) => el.getBoundingClientRect().toJSON() as DOMRect),
      )
    expect(new Set(chips.map(({ y }) => y)).size).toBe(1)
    for (const { width, height, right } of chips) {
      expect(width).toBeGreaterThanOrEqual(44)
      expect(height).toBeGreaterThanOrEqual(44)
      expect(right).toBeLessThanOrEqual(320)
    }
    // The colors are told apart where the system chooses all others.
    await page.emulateMedia({ forcedColors: 'active' })
    expect(new Set(await colors()).size).toBe(5)
  } finally {
    await context.close()
  }
})

test('F48-AC100 F48-AC94 F48-AC61: Given notes at both ends of a row, When one is written and colored in place, Then it lies over the others within the list, it stays open until it is saved, none of them moves then or later, and the note takes the room of what was written once the list is opened again', async () => {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  })
  try {
    const { page } = await openPage(browser, env, '/my/sticky-notes', {
      context,
      cookie,
    })
    const noteOf = (id: string) =>
      page.locator(`.note-entry:has(input[name='list-color-${id}'])`)
    const boundsOf = async (selector: string) => {
      const { x, width } = (await page.locator(selector).boundingBox())!
      return { left: x, right: x + width, width }
    }
    // Notes at the right end of a row of a wide screen, and at the left end of the
    // next. On a phone a note is written across the whole of the list.
    for (const [width, id, words] of [
      [1280, 'several-0', 'First'],
      [1280, 'several-1', 'Second'],
      [390, 'several-2', 'Third'],
      // Its five lines are what makes its row so high.
      [1280, 'long-1', CUT],
    ] as const) {
      await widen(page, width)
      const before = await cells(page)
      expect(before.map(({ says }) => says)).toContain(words)
      const cell = Math.min(...before.map(({ width }) => width))
      const entry = noteOf(id)
      // All of the paper opens it, below a short memo too.
      const paper = (await entry.boundingBox())!
      await entry.click({
        position: { x: paper.width / 2, y: paper.height - 14 },
      })
      const field = entry.locator('textarea')
      await expect
        .poll(() => field.evaluate((el) => el === document.activeElement))
        .toBe(true)
      expect(await cells(page)).toEqual(before)
      const flow = await boundsOf('.note-flow')
      const card = await boundsOf('.note-card:has(textarea:not([hidden]))')
      expect(card.left).toBeGreaterThanOrEqual(flow.left - 2)
      expect(card.right).toBeLessThanOrEqual(flow.right + 2)
      if (width === 390) expect(card.width).toBeGreaterThan(flow.width - 2)
      else expect(card.width).toBeGreaterThan(cell * 2)
      await field.press('Escape')
      await expect.poll(() => field.isVisible()).toBe(false)
    }

    // The menu of the first note of a row stays on the screen too.
    for (const width of [390, 320]) {
      await widen(page, width)
      for (const id of ['long-0', 'several-0', 'several-1', 'several-2']) {
        const entry = noteOf(id)
        await entry.locator('.note-actions-trigger').click()
        const menu = (await entry.locator('.note-menu').boundingBox())!
        expect(menu.x).toBeGreaterThanOrEqual(0)
        expect(menu.x + menu.width).toBeLessThanOrEqual(width)
        await page.keyboard.press('Escape')
      }
    }

    await widen(page, 1280)
    const still = await cells(page)
    const entry = noteOf('several-3')
    const field = entry.locator('textarea')
    await entry.locator('button.note-memo').click()
    // Another color, on the note and in what is saved.
    await entry.locator('.note-actions-trigger').click()
    await entry.locator('input[value=red]').check()
    await expect.poll(() => entry.getAttribute('data-color')).toBe('red')
    const status = entry.getByRole('status')
    await expect.poll(() => status.innerText()).toBe('保存しました')
    const [red, fold] = await entry.evaluate((el) => [
      getComputedStyle(el.querySelector('input[value=red]')!).backgroundColor,
      getComputedStyle(el.querySelector('.note-card')!, '::after')
        .backgroundImage,
    ])
    expect(fold).toContain(red)
    const saved = await env.DB.prepare(
      "SELECT color FROM sticky_notes WHERE id = 'several-3'",
    ).first('color')
    expect(saved).toBe('red')

    // The count shows past 90% of the limit, and turns red at it.
    const count = entry.locator('.note-count')
    await field.fill('あ'.repeat(270))
    await expect.poll(() => count.count()).toBe(0)
    await field.fill('あ'.repeat(271))
    await expect.poll(() => count.textContent()).toBe('271/300')
    const color = () => count.evaluate((el) => getComputedStyle(el).color)
    const usual = await color()
    await field.fill('あ'.repeat(300))
    await expect.poll(() => count.textContent()).toBe('300/300')
    expect(await color()).not.toBe(usual)
    expect(await color()).toBe(
      await entry.evaluate((el) => {
        const probe = el.appendChild(document.createElement('span'))
        probe.style.color = 'var(--destructive)'
        const { color } = getComputedStyle(probe)
        probe.remove()
        return color
      }),
    )
    expect(await cells(page)).toEqual(still)

    // What cannot be saved holds the note open: the press on the next one opens
    // that one, and not until it is short enough does this one close.
    await field.fill('あ'.repeat(301))
    const alert = entry.getByRole('alert')
    await expect.poll(() => alert.textContent()).toContain('300')
    const other = noteOf('alone-0')
    await other.locator('button.note-memo').click()
    await expect.poll(() => other.locator('textarea').isVisible()).toBe(true)
    expect(await field.isVisible()).toBe(true)
    // On a phone both are as wide as the list, and the one written now is on top.
    await widen(page, 390)
    const depth = (note: typeof entry) =>
      note.evaluate((el) => Number(getComputedStyle(el).zIndex))
    expect(await depth(other)).toBeGreaterThan(await depth(entry))
    await other.locator('.note-actions-trigger').focus()
    expect(await depth(other)).toBeGreaterThan(await depth(entry))
    // The menu of a note before it lies over what is still open.
    const before = noteOf('several-0')
    await before.locator('.note-actions-trigger').click()
    const under = await before.locator('.note-menu').evaluate(
      (menu) =>
        [...menu.querySelectorAll('input, [role=menuitem]')].filter((item) => {
          const { left, top, width, height } = item.getBoundingClientRect()
          const at = [left + width / 2, top + height / 2] as const
          return !menu.contains(document.elementFromPoint(...at))
        }).length,
    )
    expect(under).toBe(0)
    await page.keyboard.press('Escape')
    await widen(page, 1280)
    // While what was written is on its way, the other is opened again. Saved, the
    // first closes to the size it had, whatever is in it by now, and what does not
    // fit is cut.
    const mended = Array.from({ length: 9 }, (_, i) => 'Line ' + i).join('\n')
    const answered = Promise.withResolvers<void>()
    await page.route('**/api/sticky-notes/**', async (route) => {
      await answered.promise
      await route.fallback()
    })
    await field.fill(mended)
    await other.locator('button.note-memo').click()
    await expect.poll(() => other.locator('textarea').isVisible()).toBe(true)
    expect(await field.isVisible()).toBe(true)
    answered.resolve()
    await expect.poll(() => field.isVisible()).toBe(false)
    await page.mouse.click(2, 890)
    await expect.poll(() => other.locator('textarea').isVisible()).toBe(false)
    const said = (all: typeof still) =>
      all.map((cell) =>
        cell.says === mended ? { ...cell, says: 'Fourth' } : cell,
      )
    expect(said(await cells(page))).toEqual(still)
    const [shown, whole] = await entry
      .locator('.note-memo > span')
      .evaluate((memo) => [memo.clientHeight, memo.scrollHeight])
    expect(whole).toBeGreaterThan(shown!)
    // Opened again, or as wide as another screen, the list gives it two places.
    const cell = still[0]!.width
    const wide = async () =>
      (await cells(page)).find(({ says }) => says === mended)!.width > cell * 2
    await widen(page, 1279)
    await expect.poll(wide).toBe(true)
    await widen(page, 1280)
    await page.reload()
    expect(await wide()).toBe(true)
  } finally {
    await context.close()
  }
})

test('F48-AC95 F48-AC78: Given a note, When its menu is used by keyboard, Then it reopens the editor, deletes and restores the note, and leads to the page the note is on, also in a tab of its own', async () => {
  const context = await browser.newContext()
  try {
    const { page } = await openPage(
      browser,
      env,
      '/my/sticky-notes?arrange=color',
      { context, cookie, controlTime: true },
    )
    const entry = page.locator('.note-entry').filter({ hasText: 'Second' })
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
    // "Delete" is the last, and so the one before the first.
    await trigger.press('Enter')
    await page.keyboard.press('ArrowUp')
    await page.keyboard.press('Enter')
    await expect.poll(() => entry.isVisible()).toBe(false)
    await page.getByRole('button', { name: /Undo|元に戻す/ }).press('Enter')
    await expect
      .poll(() => entry.locator('button.note-memo').isVisible())
      .toBe(true)

    // The colors, "edit" and "copy" are before the way to its page.
    const way = entry.getByRole('menuitem', {
      name: /Open the page|ページを開く/,
    })
    await trigger.click()
    const [tab] = await Promise.all([
      context.waitForEvent('page'),
      way.click({ modifiers: ['ControlOrMeta'] }),
    ])
    await tab.close()
    expect(await entry.getByRole('menu').isVisible()).toBe(false)
    await trigger.press('Enter')
    for (let i = 0; i < 7; i++) await page.keyboard.press('ArrowDown')
    expect(await way.evaluate((el) => el === document.activeElement)).toBe(true)
    await page.keyboard.press('Enter')
    await page.waitForURL('**/@owner/several/2')
  } finally {
    await context.close()
  }
})
