import { afterAll, beforeAll, expect, test } from 'vitest'
import { chromium, type Browser, type Locator } from 'playwright'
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

const boxOf = async (place: Locator) => (await place.boundingBox())!
const colorOf = (place: Locator) =>
  place.evaluate((el) => getComputedStyle(el).backgroundColor)

test('F48-AC93 F48-AC94 F48-AC96 F48-AC97 F48-AC61: Given notes on the list, when one is written and colored in place, then nothing else moves, and it stays open until it is saved', async () => {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  })
  try {
    const { page } = await openPage(browser, env, '/my/sticky-notes', {
      context,
      cookie,
    })
    const [entry, next] = [0, 1].map((n) => page.locator('.note-entry').nth(n))
    const image = entry.locator('.note-image')
    const paper = entry.locator('button.note-paper')
    const field = entry.locator('textarea')
    const actions = entry.locator('.note-actions-trigger')
    const title = entry.locator('.note-of > strong')

    // The paper lies on the page of the slide, over its lower right corner.
    const [picture, note] = [await boxOf(image), await boxOf(paper)]
    expect(picture.width / picture.height).toBeCloseTo(16 / 9, 1)
    expect(note.x).toBeGreaterThan(picture.x + picture.width / 3)
    expect(note.x + note.width).toBeGreaterThan(picture.x + picture.width)
    expect(note.y).toBeGreaterThan(picture.y + picture.height / 3)
    expect(note.y + note.height).toBeLessThan(picture.y + picture.height)
    const green = await colorOf(paper)
    expect(green).toBe(
      await page
        .locator('.note-chip[data-color=green]')
        .evaluate((el) => getComputedStyle(el, '::before').backgroundColor),
    )

    // The way to more is at the end of the line of the title, and opens a menu.
    const rest = await Promise.all([actions, title, next].map(boxOf))
    expect(rest[0].width).toBeGreaterThanOrEqual(44)
    expect(rest[0].height).toBeGreaterThanOrEqual(44)
    expect(rest[1].y).toBeGreaterThanOrEqual(picture.y + picture.height)
    expect(rest[0].x).toBeGreaterThan(rest[1].x + rest[1].width)
    await actions.click()
    expect(await field.isVisible()).toBe(false)
    const menu = entry.getByRole('menu')
    const menuBox = await boxOf(menu)
    expect(menuBox.y).toBeCloseTo(rest[0].y + rest[0].height, 0)
    expect(menuBox.x + menuBox.width).toBeCloseTo(rest[0].x + rest[0].width, 0)
    await menu.getByRole('menuitem', { name: 'テキストを編集' }).click()

    // The writing takes the place of the paper and of the page under it.
    await expect
      .poll(() => field.evaluate((el) => el === document.activeElement))
      .toBe(true)
    const caret = await field.evaluate((el: HTMLTextAreaElement) => [
      el.selectionStart,
      el.selectionEnd,
      el.value.length,
    ])
    expect(new Set(caret).size).toBe(1)
    expect(await menu.isVisible()).toBe(false)
    expect(await paper.isVisible()).toBe(false)
    const written = await boxOf(field)
    expect(written.x).toBeCloseTo(picture.x, 0)
    expect(written.y).toBeCloseTo(picture.y, 0)
    expect(written.height).toBeCloseTo(picture.height, 0)
    expect(await colorOf(field)).toBe(green)
    expect(await Promise.all([actions, title, next].map(boxOf))).toEqual(rest)

    // Another color, on the note and in what is saved.
    await actions.click()
    await entry.locator('input[value=red]').check()
    await expect.poll(() => colorOf(field)).not.toBe(green)
    const status = entry.getByRole('status')
    await expect.poll(() => status.innerText()).toBe('保存しました')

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

    // What cannot be saved holds the note open: the press on the next one opens
    // that one, and not until it is short enough does this one close.
    await field.fill('あ'.repeat(301))
    const alert = entry.getByRole('alert')
    await expect.poll(() => alert.textContent()).toContain('300')
    await next.locator('button.note-paper').click()
    await expect.poll(() => next.locator('textarea').isVisible()).toBe(true)
    expect(await field.isVisible()).toBe(true)
    await field.fill('あ'.repeat(120))
    await page.mouse.click(2, 790)
    await expect.poll(() => field.isVisible()).toBe(false)
    await expect.poll(() => next.locator('textarea').isVisible()).toBe(false)

    // Longer than its paper: cut there, inside the picture, and whole when open.
    const wide = await boxOf(paper)
    expect(wide.width).toBeGreaterThan(note.width * 1.4)
    expect(wide.y).toBeGreaterThan(picture.y)
    await paper.click()
    expect(await field.inputValue()).toHaveLength(120)
    await field.press('Escape')

    // Fewer stand in a row on a narrower screen, and nothing reaches past it.
    for (const [width, columns] of [
      [1001, 3],
      [1000, 2],
      [641, 2],
      [640, 1],
      [320, 1],
    ]) {
      await page.setViewportSize({ width, height: 800 })
      expect(
        await page.evaluate(() => [
          getComputedStyle(
            document.querySelector('.note-entries')!,
          ).gridTemplateColumns.split(' ').length,
          document.documentElement.scrollWidth,
        ]),
      ).toEqual([columns, width])
    }
    const chips = await page
      .locator('.note-chip')
      .evaluateAll((all) =>
        all.map((el) => el.getBoundingClientRect().toJSON() as DOMRect),
      )
    expect(new Set(chips.map(({ y, height }) => y + height / 2)).size).toBe(1)
    for (const { width, height, right } of chips) {
      expect(width).toBeGreaterThanOrEqual(44)
      expect(height).toBeGreaterThanOrEqual(44)
      expect(right).toBeLessThanOrEqual(320)
    }
    // The colors are told apart where the system chooses all others.
    await page.emulateMedia({ forcedColors: 'active' })
    const discs = await page
      .locator('.note-chip[data-color]')
      .evaluateAll((all) =>
        all.map((el) => getComputedStyle(el, '::before').backgroundColor),
      )
    expect(new Set(discs).size).toBe(5)
  } finally {
    await context.close()
  }
})

test('F48-AC96 F48-AC78: the preview menu can reopen the editor by keyboard and delete and restore the note', async () => {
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
    // The keyboard goes from the cover to its paper, and shows that it is there.
    const paper = entry.locator('button.note-paper')
    const outline = () => paper.evaluate((el) => getComputedStyle(el).outline)
    const usual = await outline()
    await entry.locator('.note-image').focus()
    await page.keyboard.press('Tab')
    expect(await paper.evaluate((el) => el === document.activeElement)).toBe(
      true,
    )
    expect(await outline()).not.toBe(usual)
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
      .poll(() => entry.locator('button.note-paper').isVisible())
      .toBe(true)
  } finally {
    await context.close()
  }
})

test('F48-AC28 F48-AC93: Given notes on slides that are gone, and one on a slide that is not, When they are read at any width, Then no memo is cut without “…”, those that cannot be opened are whole, nothing lies over the words around them, and writing one moves nothing', async () => {
  const short = '前半部分に書いたことはここまでで、後半の内容は重要です。'
  const gone = [short, '1\n2\n3\n4\n5\n6\n7', 'あ'.repeat(300)]
  const seed = (id: string, deckId: string, note: string, now: number) =>
    createStickyNote(env.DB, {
      id,
      userId: OWNER_ID,
      deck: {
        deckId,
        slug: deckId,
        title: 'A title longer than the line it is on',
        authorHandle: 'somebody-else',
      },
      input: { note, page: 12, color: 'red' },
      now,
    })
  await seedPublic(env.DB, 'long', 1, 'A title longer than the line it is on')
  await seed('list-look-short', 'long', short, 200)
  for (const [i, note] of gone.entries())
    await seed('list-look-gone-' + i, 'gone-' + i, note, 300 + i)
  const context = await browser.newContext()
  try {
    const { page } = await openPage(
      browser,
      env,
      '/my/sticky-notes?arrange=newest',
      { context, cookie },
    )
    for (const width of [1280, 390, 320]) {
      await page.setViewportSize({ width, height: 800 })
      const cut = await page.locator('.note-paper > span').evaluateAll((all) =>
        all.filter((words) => {
          const five = 5 * parseFloat(getComputedStyle(words).lineHeight)
          const most = words.closest('.note-entry')!.querySelector('.note-gone')
            ? Infinity
            : five
          return words.clientHeight + 1 < Math.min(words.scrollHeight, most)
        }),
      )
      expect(cut).toEqual([])
      const crossed = await page
        .locator('.note-entry:has(.note-gone)')
        .evaluateAll((entries) =>
          entries.map((entry) => {
            const box = (part: string) =>
              entry.querySelector(part)!.getBoundingClientRect()
            const why = document.createRange()
            why.selectNodeContents(entry.querySelector('.note-gone')!)
            return [
              why.getBoundingClientRect().bottom > box('.note-paper').top,
              box('.note-paper').bottom > box('.note-of').top,
              [...entry.querySelectorAll('.note-of > *')].some(
                (part) =>
                  part.getBoundingClientRect().right >
                  box('.note-sheet > form').left,
              ),
              box('.note-of > strong').width < 60,
            ]
          }),
        )
      expect(crossed).toEqual(gone.map(() => [false, false, false, false]))
    }

    // On the narrowest screen the line under a cover is full. How the note is saved
    // takes the place of the page and the day, and only the title gives way.
    const open = page.locator('.note-entry:has([href^="/@owner/long"])')
    const line = () =>
      open.evaluate((entry) => {
        const box = (part: Element) => {
          const { left, right, top } = part.getBoundingClientRect()
          return { left, right, top: top + scrollY }
        }
        return {
          title: box(entry.querySelector('.note-of > strong')!),
          rest: [
            ...entry.querySelectorAll(
              '.note-of > :not(strong), [role=status], .note-count, .note-actions-trigger',
            ),
          ]
            .map(box)
            .filter(({ left, right }) => right > left)
            .sort((a, b) => a.left - b.left),
          next: box([...document.querySelectorAll('.note-entry')].at(-1)!).top,
        }
      })
    const inOrder = ({ title, rest }: Awaited<ReturnType<typeof line>>) =>
      [title, ...rest].every(
        ({ left, right }, n, all) =>
          right > left && (n === 0 || all[n - 1].right <= left),
      )
    const before = await line()
    expect(before.rest).toHaveLength(3)
    expect(inOrder(before)).toBe(true)
    await open.locator('button.note-paper').click()
    await expect.poll(() => open.locator('textarea').isVisible()).toBe(true)
    await open.locator('textarea').fill('あ'.repeat(280))
    await expect
      .poll(() => open.getByRole('status').innerText())
      .toBe('保存しました')
    expect(await open.locator('.note-count').innerText()).toBe('280/300')
    const after = await line()
    expect(after.rest).toHaveLength(3)
    expect(inOrder(after)).toBe(true)
    expect([after.title.left, after.title.top, after.next]).toEqual([
      before.title.left,
      before.title.top,
      before.next,
    ])
  } finally {
    await context.close()
  }
})
