import {
  chromium,
  firefox,
  webkit,
  type Browser,
  type Locator,
  type Page,
} from 'playwright'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { applyMigrations } from '../db/test-migrations'
import {
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { createStickyNote } from '../sticky-notes/store'
import { openTestBrowser } from '../test-open-browser'
import { pastTheWindow } from '../test-past-the-window'
import { getPlatformProxy } from '../test-platform'
import { handwritten, serve, store } from './test-page-nav-browser'

const platform = await getPlatformProxy<Env>({ persist: false })
const limiter = { limit: async () => ({ success: true }) }
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
  VIEWER_RATE_LIMITER: limiter,
  CONTENT_RATE_LIMITER: limiter,
} as unknown as Env
let browser: Browser
let reader: string
const NOTED = [1, 3, 4, 6, 7, 9, 12, 15, 18, 24]

beforeAll(async () => {
  await applyMigrations(env.DB)
  await signIn(env)
  reader = await signIn(env, 'reader', { id: 'reader' })
  for (const slug of ['noted', 'plain']) {
    const id = await seedPublic(env.DB, slug, 1, '猫の首輪に、加速度センサー')
    await store(env, id, 'index.html', Buffer.from(handwritten))
  }
  for (const page of NOTED)
    await createStickyNote(env.DB, {
      id: 'note-' + page,
      userId: 'reader',
      deck: {
        deckId: 'noted',
        slug: 'noted',
        title: 'noted',
        authorHandle: 'owner',
      },
      input: {
        page,
        note: `${page} ページのメモ。`.repeat(3),
        color: 'yellow',
      },
      now: page,
    })
  browser = await openTestBrowser(
    { chromium, firefox, webkit }[process.env.BROWSER ?? 'chromium'] ??
      chromium,
  )
}, 60_000)
afterAll(async () => {
  await browser?.close()
  await platform.dispose()
})

async function withPage(
  path: string,
  [width, height]: readonly [number, number],
  run: (page: Page) => Promise<void>,
) {
  const page = await browser.newPage({
    locale: 'ja-JP',
    viewport: { width, height },
  })
  try {
    await page.route('**/*', (route) => serve(route, env, reader))
    await page.goto(TEST_ORIGIN + '/@owner/' + path)
    await run(page)
  } finally {
    await page.close()
  }
}

const box = async (part: Locator) => {
  const found = await part.boundingBox()
  if (!found) throw new Error('Not on screen')
  return found
}
const notes = (page: Page) => page.locator('.papers > li')
const here = (page: Page) => page.locator('.papers > [data-here]')
const label = (page: Page) => page.locator('.viewer-page-label').innerText()

/** Where the parts of the page are, and the reader's disc. */
const parts = async (page: Page) => ({
  slides: await box(page.locator('.stage')),
  row: await box(page.locator('.viewer-nav')),
  place: await box(page.locator('.papers')),
  button: await box(page.locator('.sticky-trigger')),
  note: await box(here(page)),
  radius: await page
    .locator('.slide-discs')
    .evaluate(
      (cell) => parseFloat(getComputedStyle(cell, '::after').width) / 2,
    ),
})

test('F48-AC112, F48-AC113, F48-AC115, F48-AC130, F03-AC268: Given a reader with many notes on slides, When they open on screens of several sizes, Then on a wide one the slides make room for all of them on the disc, over the button, and else those of the page in view stand under the title, on the colour of the disc', async () => {
  await withPage('noted/12', [1280, 720], async (page) => {
    await expect.poll(() => label(page)).toBe('12 / 24')
    for (const [width, height, slides] of [
      [1280, 720, 800],
      // Rounded up to a whole pixel, as the frame of the slides is.
      [1280, 640, 790],
      [1280, 500, 541],
      [1024, 768, 612],
      [1920, 1080, 1440],
    ] as const) {
      const at = `${width}x${height}`
      await page.setViewportSize({ width, height })
      await page.reload()
      await expect.poll(() => label(page)).toBe('12 / 24')
      expect(await notes(page).count()).toBe(NOTED.length)
      const p = await parts(page)
      expect(Math.round(p.slides.width), at).toBe(slides)
      const corner = {
        x: p.slides.x + p.slides.width,
        y: p.slides.y + p.slides.height,
      }
      expect(Math.abs(p.radius - p.slides.height), at).toBeLessThan(1)
      expect(p.place.x, at).toBeGreaterThan(corner.x)
      // The one furthest from the centre of the disc, on its edge.
      expect(
        Math.hypot(p.place.x + p.place.width - corner.x, corner.y - p.place.y),
        at,
      ).toBeCloseTo(p.radius, 0)
      expect(p.place.y + p.place.height, at).toBeLessThanOrEqual(p.button.y)
      expect(p.row.y + p.row.height, at).toBeLessThanOrEqual(height)
      // That of the page in view is seen, however many there are before it.
      expect(p.note.y, at).toBeGreaterThanOrEqual(p.place.y)
      expect(p.note.y + p.note.height, at).toBeLessThanOrEqual(
        p.place.y + p.place.height,
      )
      expect(await pastTheWindow(page), at).toBeLessThanOrEqual(0)
    }
    // The colour of the disc, which the ground takes the place of.
    const readers = await page
      .locator('.slide-discs')
      .evaluate((cell) => getComputedStyle(cell, '::after').backgroundColor)
    for (const [width, height] of [
      [390, 664],
      [320, 568],
      [600, 820],
      [820, 1180],
      [844, 390],
    ] as const) {
      const at = `${width}x${height}`
      await page.setViewportSize({ width, height })
      await expect
        .poll(async () => (await box(page.locator('.stage'))).width, {
          message: at,
        })
        .toBe(width)
      expect(await notes(page).locator('visible=true').count()).toBe(1)
      const title = page.locator('.viewer-title')
      const t = await box(title)
      const n = await box(here(page))
      expect(n.y, at).toBeGreaterThanOrEqual(t.y + t.height)
      expect(n.y - t.y - t.height, at).toBeLessThan(30)
      const head = page.locator('.slide-head')
      const ground = await box(head)
      expect([ground.x, ground.width], at).toEqual([0, width])
      expect(ground.y + ground.height, at).toBeGreaterThan(n.y + n.height)
      const colours = await page.evaluate(() =>
        ['.viewer-nav', '.slide-head', '.slide-discs'].map(
          (part, n) =>
            getComputedStyle(
              document.querySelector(part)!,
              n === 2 ? '::before' : undefined,
            ).backgroundColor,
        ),
      )
      // Not that of the author's disc, which is still there.
      expect(colours[0], at).toBe(colours[1])
      expect(colours[1], at).not.toBe(colours[2])
      expect(colours[1], at).toBe(readers)
      const button = await box(page.locator('.sticky-trigger'))
      expect(n.x + n.width, at).toBeLessThanOrEqual(button.x)
      expect(await pastTheWindow(page), at).toBeLessThanOrEqual(0)
      // Any title is broken as it is beside the disc, where there are no notes.
      const heights = await page.evaluate(() => {
        const frame = document.querySelector('.slide-page')!
        const heading = document.querySelector('.viewer-title h1')!
        const own = heading.textContent
        const all = [own, 'M'.repeat(200)].map((words) => {
          heading.textContent = words
          return [true, false].map((hasNotes) => {
            frame.toggleAttribute('data-notes', hasNotes)
            return heading.getBoundingClientRect().height
          })
        })
        heading.textContent = own
        frame.toggleAttribute('data-notes', true)
        return all
      })
      for (const [beside, without] of heights) expect(beside, at).toBe(without)
    }
    // Where the slides are smallest, the card of the last page is still within them.
    await page.emulateMedia({ reducedMotion: 'reduce' })
    for (const [width, height] of [
      [961, 700],
      [1024, 768],
    ] as const) {
      await page.setViewportSize({ width, height })
      await page.goto(TEST_ORIGIN + '/@owner/noted/24')
      const card = page.locator('.end-card')
      await card.waitFor()
      const slides = await box(page.locator('.stage'))
      for (const part of ['.end-actions', '.note-card', '.end-close']) {
        const p = await box(card.locator(part))
        const at = `${part} at ${width}x${height}`
        expect(p.y, at).toBeGreaterThanOrEqual(slides.y)
        expect(p.y + p.height, at).toBeLessThanOrEqual(slides.y + slides.height)
      }
    }
  })
}, 60_000)

test('F48-AC113, F48-AC114, F48-AC119: Given notes on many pages, or none yet, When one of another page is pressed, the slides are turned, and the first note is stuck and deleted, Then the page and the notes follow each other, and the slides make room and take it back', async () => {
  await withPage('noted/3', [1280, 720], async (page) => {
    await expect.poll(() => label(page)).toBe('3 / 24')
    expect(await here(page).innerText()).toContain('3 ページのメモ')
    await page.getByRole('link', { name: '6 ページの付箋へ' }).click()
    await expect.poll(() => label(page)).toBe('6 / 24')
    await expect.poll(() => here(page).innerText()).toContain('6 ページのメモ')
    expect(new URL(page.url()).pathname).toBe('/@owner/noted/6')
    await page.getByRole('button', { name: '次のページ' }).click()
    await expect.poll(() => here(page).innerText()).toContain('7 ページのメモ')
    // Between two pages with a note there is one without any.
    await page.getByRole('button', { name: '次のページ' }).click()
    await expect.poll(() => here(page).count()).toBe(0)
  })
  await withPage('plain/3', [1280, 720], async (page) => {
    const width = async () =>
      Math.round((await box(page.locator('.stage'))).width)
    await expect.poll(() => label(page)).toBe('3 / 24')
    expect(await width()).toBe(932)
    const dialog = page.locator('dialog[open]')
    await page.locator('.sticky-trigger').click()
    await dialog.locator('textarea:not([disabled])').fill('はじめの 1 枚')
    const memo = here(page).locator('.marker')
    await expect.poll(() => memo.innerText()).toBe('はじめの 1 枚')
    expect(await width()).toBe(800)
    await dialog.locator('.note-actions-trigger').click()
    await dialog.getByRole('menuitem', { name: '付箋を削除' }).click()
    await expect.poll(() => notes(page).count()).toBe(0)
    expect(await width()).toBe(932)
  })
}, 60_000)

test('F48-AC116, F48-AC118, F48-AC119, F48-AC120: Given the note of the page in view, When it is marked, copied, opened to be edited and deleted from its menu, Then each is done, with the focus where one goes on, and the marker is still there after a reload', async () => {
  await withPage('noted/3', [1280, 720], async (page) => {
    await expect.poll(() => label(page)).toBe('3 / 24')
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
    const menu = here(page).getByRole('button', { name: '付箋の操作' })
    const choose = async (name: string) => {
      await menu.click()
      await page.getByRole('menuitem', { name }).click()
    }
    const target = await box(menu)
    expect(Math.min(target.width, target.height)).toBeGreaterThanOrEqual(44)
    // Only the note in view has it.
    expect(await page.getByRole('button', { name: '付箋の操作' }).count()).toBe(
      1,
    )

    const saved = page.waitForResponse(
      (answer) => answer.request().method() === 'PATCH' && answer.ok(),
    )
    await choose('マーカーを引く')
    const marked = here(page).locator('[data-marked]')
    await expect.poll(() => marked.count()).toBe(1)
    expect(await menu.evaluate((b) => b === document.activeElement)).toBe(true)
    await saved
    await page.reload()
    await expect.poll(() => label(page)).toBe('3 / 24')
    expect(await marked.count()).toBe(1)

    await choose('コピー')
    await here(page).getByText('コピーしました').waitFor()
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      `${await marked.innerText()}\n— 猫の首輪に、加速度センサー 3 ページ ${TEST_ORIGIN}/@owner/noted/3`,
    )

    await choose('編集')
    const memo = page.locator('dialog[open] textarea:not([disabled])')
    await memo.waitFor()
    expect(await memo.inputValue()).toContain('3 ページのメモ')
    await page.keyboard.press('Escape')

    await choose('削除')
    await expect.poll(() => here(page).count()).toBe(0)
    expect(
      await page
        .locator('.sticky-trigger')
        .evaluate((b) => b === document.activeElement),
    ).toBe(true)
    await page.getByRole('button', { name: '元に戻す' }).click()
    await expect.poll(() => marked.count()).toBe(1)
  })
}, 60_000)
