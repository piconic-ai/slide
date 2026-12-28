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
  for (const slug of ['noted', 'plain', 'blank', 'read']) {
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
const widthOf = async (page: Page) =>
  Math.round((await box(page.locator('.stage'))).width)
const notes = (page: Page) => page.locator('.papers > li')
const here = (page: Page) => page.locator('.papers > [data-here]')
const label = (page: Page) => page.locator('.viewer-page-label').innerText()

/** Brings the sheet out. A press before the page is awake does nothing. */
async function bringOut(page: Page) {
  const sheet = page.locator('.note-sheet')
  const isOut = async () => {
    if (!(await sheet.isVisible()))
      await page.locator('.sticky-trigger').click()
    return sheet.isVisible()
  }
  await expect.poll(isOut).toBe(true)
}

/** A keyboard over the lower part of the window. The browsers of the tests have none. */
const bringKeys = (page: Page, seen: number) =>
  page.evaluate((height) => {
    const view = window.visualViewport!
    Object.defineProperty(view, 'height', { value: height })
    view.dispatchEvent(new Event('resize'))
  }, seen)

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

test('F48-AC112, F48-AC137, F48-AC115, F48-AC130, F03-AC268, F48-AC143: Given a reader with many notes on slides, When they open on screens of several sizes, Then on a wide one the slides make room for all of them on the disc, over the button, and else those of the page in view stand under the title, on the colour of the disc', async () => {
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
      // Any title is broken as it is beside the disc, where there are no notes, but in
      // Firefox for one that has no place to break.
      const others = process.env.BROWSER === 'firefox' ? [] : ['M'.repeat(200)]
      const heights = await page.evaluate((others) => {
        const frame = document.querySelector('.slide-page')!
        const heading = document.querySelector('.viewer-title h1')!
        const own = heading.textContent
        const all = [own, ...others].map((words) => {
          heading.textContent = words
          return [true, false].map((hasNotes) => {
            frame.toggleAttribute('data-notes', hasNotes)
            return heading.getBoundingClientRect().height
          })
        })
        heading.textContent = own
        frame.toggleAttribute('data-notes', true)
        return all
      }, others)
      for (const [beside, without] of heights) expect(beside, at).toBe(without)
    }
    // What can be had back of a sheet stays clear of the bar under it, which takes two
    // lines on a narrow phone where it says two things at once.
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 568 })
      const [high, low] = await page.evaluate(() => {
        const bars = [...document.querySelectorAll('.note-undo-toast')]
        bars.sort((a) => (a.matches('.of-draft') ? -1 : 1))
        const [sheet, note] = bars as [HTMLElement, HTMLElement]
        const [said, failed] = note.children as unknown as HTMLElement[]
        const shown = [sheet, note, ...sheet.children, ...note.children]
        for (const part of shown) part.toggleAttribute('hidden', false)
        sheet.querySelector('span')!.textContent = '書きかけの付箋を消しました'
        said!.textContent = 'コピーしました'
        failed!.hidden = true
        return bars.map((bar) => bar.getBoundingClientRect().toJSON())
      })
      expect(high.bottom, `${width}`).toBeLessThanOrEqual(low.top)
    }
    // However long one stays on the last page, nothing comes over the slides.
    await page.clock.install()
    await page.goto(TEST_ORIGIN + '/@owner/read/24')
    await expect.poll(() => label(page)).toBe('24 / 24')
    await page.clock.runFor(60_000)
    const { x, y, width, height } = await box(page.locator('.stage'))
    const [across, down] = [x + width / 2, y + height / 2]
    expect(
      await page.evaluate(
        ([left, top]) => document.elementFromPoint(left!, top!)?.id,
        [across, down],
      ),
    ).toBe('deck')
    // One writes there as on any other page.
    await bringOut(page)
    await page.keyboard.type('終わりのメモ')
    await page.keyboard.press('Enter')
    const last = here(page).locator('.marker')
    await expect.poll(() => last.allInnerTexts()).toEqual(['終わりのメモ'])
  })
}, 60_000)

test('F48-AC101, F48-AC147, F48-AC119, F48-AC122, F48-AC137: Given notes on many pages, or none yet, When one of another page is pressed, the slides are turned, all are put away, and two notes are stuck on one page and deleted, Then the page and the notes follow each other, and the slides make room and take it back', async () => {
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

    // Put away, they leave their room to the slides, on the next page from its first
    // frame on.
    const choose = async (name: string) => {
      await page.locator('.more-menu > summary').click()
      await page.getByRole('button', { name }).click()
    }
    await choose('付箋をしまう')
    await expect.poll(() => widthOf(page)).toBe(932)
    expect(await page.locator('.papers').isVisible()).toBe(false)
    await page.addInitScript(() => {
      const seen = new Set<number>()
      Object.assign(window, { widthsSeen: seen })
      const look = () => {
        const slides = document.querySelector('.stage')
        if (slides) seen.add(Math.round(slides.getBoundingClientRect().width))
        requestAnimationFrame(look)
      }
      requestAnimationFrame(look)
    })
    await page.reload()
    await expect.poll(() => label(page)).toBe('8 / 24')
    expect(
      await page.evaluate(() => [
        ...(window as unknown as { widthsSeen: Set<number> }).widthsSeen,
      ]),
    ).toEqual([932])
    // The sheet has the room for itself.
    await bringOut(page)
    await expect.poll(() => widthOf(page)).toBe(800)
    expect(await page.locator('.papers').isVisible()).toBe(false)
    await page.keyboard.press('Escape')
    await expect.poll(() => widthOf(page)).toBe(932)
    await choose('付箋を出す')
    await expect.poll(() => widthOf(page)).toBe(800)
    expect(await page.locator('.papers').isVisible()).toBe(true)
  })
  await withPage('plain/3', [1280, 720], async (page) => {
    const width = () => widthOf(page)
    await expect.poll(() => label(page)).toBe('3 / 24')
    expect(await width()).toBe(932)
    // They make room for the sheet already, and take it back where it is given up.
    await bringOut(page)
    await expect.poll(width).toBe(800)
    await page.keyboard.press('Escape')
    await expect.poll(width).toBe(932)
    // The sheet is there at once, and under the slides for as long as they are on
    // their way out of its place.
    const seen = await page.evaluate(async () => {
      document.querySelector<HTMLElement>('.sticky-trigger')!.click()
      await new Promise(requestAnimationFrame)
      const slides = document.querySelector('.stage')!
      const sheet = document.querySelector('.note-sheet')!
      const moves = document.getAnimations()
      for (const move of moves) move.pause()
      return [30, 230].map((at) => {
        for (const move of moves) move.currentTime = at
        const { left, top, height } = sheet.getBoundingClientRect()
        const { right } = slides.getBoundingClientRect()
        const [upper] = document.elementsFromPoint(
          (left + right) / 2,
          top + height / 3,
        )
        for (const move of moves) if (at === 230) move.finish()
        return { isOver: right > left, isSlides: slides.contains(upper!) }
      })
    })
    expect(seen).toEqual([
      { isOver: true, isSlides: true },
      { isOver: false, isSlides: false },
    ])
    await expect.poll(width).toBe(800)
    await page.keyboard.type('はじめの 1 枚')
    await page.keyboard.press('Enter')
    const memos = here(page).locator('.marker')
    await expect.poll(() => memos.allInnerTexts()).toEqual(['はじめの 1 枚'])
    // The button has the focus, and the next one is for the same page.
    await page.keyboard.press('Enter')
    await page.keyboard.type('もう 1 枚')
    await page.keyboard.press('Enter')
    await expect
      .poll(() => memos.allInnerTexts())
      .toEqual(['はじめの 1 枚', 'もう 1 枚'])
    await expect.poll(width).toBe(800)
    for (const left of [1, 0]) {
      await page.getByRole('button', { name: '付箋の操作' }).first().click()
      await page.getByRole('menuitem', { name: '削除' }).click()
      await expect.poll(() => notes(page).count()).toBe(left)
    }
    await expect.poll(width).toBe(932)
  })
}, 60_000)

test('F48-AC152, F48-AC149, F48-AC151: Given one who turns the slides with the keys, When M is pressed there, a memo written and stuck with Enter, Then it is on the page in view, and the keys turn the slides again, and the button tells of both keys to one who points at it', async () => {
  await withPage('plain/6', [1280, 720], async (page) => {
    await expect.poll(() => label(page)).toBe('6 / 24')
    // The page knows that the slides have the focus before the browser sends the keys
    // there. The slides know it once it does.
    const inSlides = async () => {
      const slides = page.frames().find((frame) => frame.parentFrame())
      return (await slides?.evaluate(() => document.hasFocus())) ?? false
    }
    await expect.poll(inSlides).toBe(true)
    await page.keyboard.press('ArrowRight')
    await expect.poll(() => label(page)).toBe('7 / 24')
    const memo = page.locator('.note-sheet textarea')
    // A press before the page is awake does nothing.
    const isOut = async () => {
      if (await inSlides()) await page.keyboard.press('m')
      return memo.isVisible()
    }
    await expect.poll(isOut).toBe(true)
    await expect
      .poll(() => memo.evaluate((m) => m === document.activeElement))
      .toBe(true)
    const told = page.locator('.sticky-trigger > .tooltip')
    await page.locator('.sticky-trigger').hover()
    await expect.poll(() => told.isVisible()).toBe(false)
    expect(await inSlides()).toBe(false)
    await page.keyboard.type('mの字も書ける')
    expect(await memo.inputValue()).toBe('mの字も書ける')
    await expect.poll(() => told.innerText()).toMatch(/^貼る\s+Enter$/)
    await page.keyboard.press('Enter')
    const stuck = here(page).locator('.marker')
    await expect.poll(() => stuck.allInnerTexts()).toEqual(['mの字も書ける'])
    await expect.poll(inSlides).toBe(true)
    await expect.poll(() => told.innerText()).toMatch(/^付箋を貼る\s+M$/)
    // Over the page itself: it hears nothing of a pointer that is in the slides at once.
    await page.mouse.move(900, 690)
    await expect.poll(() => told.isVisible()).toBe(false)
    await page.keyboard.press('ArrowRight')
    await expect.poll(() => label(page)).toBe('8 / 24')
  })
}, 60_000)

test('F48-AC116, F48-AC117, F48-AC118, F48-AC119, F48-AC120, F48-AC146: Given the note of the page in view, When it is marked, copied, edited and deleted from its menu, Then each is done, with the focus where one goes on, and the marker is still there after a reload', async () => {
  await withPage('noted/3', [1280, 720], async (page) => {
    await expect.poll(() => label(page)).toBe('3 / 24')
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

    // Only Chromium lets a test read the clipboard.
    const reads = (process.env.BROWSER ?? 'chromium') === 'chromium'
    if (reads)
      await page
        .context()
        .grantPermissions(['clipboard-read', 'clipboard-write'])
    else
      await page.evaluate(() => {
        navigator.clipboard.readText = async () => Reflect.get(window, 'copied')
        navigator.clipboard.writeText = async (text) =>
          void Object.assign(window, { copied: text })
      })
    const size = await box(here(page))
    await choose('コピー')
    const toast = page.locator('.note-undo-toast:not(.of-draft)')
    await expect.poll(() => toast.innerText()).toBe('コピーしました')
    // It is not said in the note, which has the size and the place that it had.
    expect(await box(here(page))).toEqual(size)
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      `${await marked.innerText()}\n— 猫の首輪に、加速度センサー 3 ページ ${TEST_ORIGIN}/@owner/noted/3`,
    )

    await choose('編集')
    const memo = page.locator('.note-sheet textarea')
    const was = await marked.innerText()
    expect(await memo.inputValue()).toBe(was)
    await page.keyboard.type('書き足し')
    await page.keyboard.press('Escape')
    await memo.waitFor({ state: 'hidden' })
    expect(await marked.innerText()).toBe(was)
    await choose('編集')
    await page.keyboard.type('書き足し')
    await page.getByRole('button', { name: '保存' }).click()
    await expect.poll(() => marked.innerText()).toBe(was + '書き足し')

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

test('F48-AC107, F48-AC109, F48-AC110, F48-AC123: Given a wide screen, and a phone with its keyboard to which its reader is back from signing in, When the sheet is out, Then it stands by its button and covers neither the slides nor their pages, which can be turned, and a draft that was given up can be had back', async () => {
  for (const [path, width, height, seen, slides] of [
    ['blank/3', 1280, 720, 720, 84],
    ['blank/3?sticky=new', 390, 664, 374, 0],
  ] as const)
    await withPage(path, [width, height], async (page) => {
      await expect.poll(() => label(page)).toBe(width < 500 ? '3/24' : '3 / 24')
      const button = page.locator('.sticky-trigger')
      if (path.endsWith('=new')) await page.locator('.note-sheet').waitFor()
      else await bringOut(page)
      expect(new URL(page.url()).search).toBe('')
      const sheet = page.getByRole('dialog', { name: '3 ページに付箋を貼る' })
      const memo = sheet.getByRole('textbox')
      expect(await memo.evaluate((f) => f === document.activeElement)).toBe(
        true,
      )
      expect(await button.isDisabled()).toBe(true)
      if (seen < height) await bringKeys(page, seen)
      const lowest = async () => {
        const { y, height } = await box(button)
        return y + height
      }
      await expect.poll(lowest).toBeLessThanOrEqual(seen)
      const stage = page.locator('.stage')
      for (const part of [sheet, stage])
        await part.evaluate((element) =>
          Promise.allSettled(
            element.getAnimations().map((one) => one.finished),
          ),
        )
      await expect.poll(async () => (await box(stage)).y).toBe(slides)
      const s = await box(sheet)
      const next = page.getByRole('button', { name: '次のページ' })
      for (const part of [stage, next, button]) {
        const p = await box(part)
        expect(p.y + p.height).toBeLessThanOrEqual(seen)
        expect(
          s.x >= p.x + p.width ||
            p.x >= s.x + s.width ||
            s.y >= p.y + p.height ||
            p.y >= s.y + s.height,
        ).toBe(true)
      }
      expect(s.y + s.height).toBeLessThanOrEqual(seen)
      expect(await pastTheWindow(page)).toBeLessThanOrEqual(0)

      await page.keyboard.type('書きかけ')
      expect(
        await page.getByRole('button', { name: '貼る', exact: true }).count(),
      ).toBe(1)
      // It outlives the page, for the reader and the tab.
      await page.reload()
      await expect.poll(() => sheet.isVisible()).toBe(true)
      expect(await memo.inputValue()).toBe('書きかけ')
      await next.click()
      await expect.poll(() => sheet.innerText()).toContain('3 ページ')
      // Only the sheet itself puts it away.
      await stage.click({ position: { x: 40, y: 40 }, force: true })
      expect(await memo.inputValue()).toBe('書きかけ')
      await sheet.getByRole('button', { name: '閉じる' }).click()
      await sheet.waitFor({ state: 'hidden' })
      await page.getByRole('button', { name: '元に戻す' }).click()
      expect(await memo.inputValue()).toBe('書きかけ')
      await button.click()
      await expect.poll(() => notes(page).count()).toBe(1)
      await page.getByRole('button', { name: '前のページ' }).click()
      await expect
        .poll(() => here(page).locator('.marker').innerText())
        .toBe('書きかけ')
      if (width < 500) {
        await page.setViewportSize({ width: 320, height: 568 })
        await bringOut(page)
        expect(await pastTheWindow(page)).toBeLessThanOrEqual(0)
      }
      await page.evaluate(async () => {
        const slides = '/api/sticky-notes/owner/blank'
        const { notes }: { notes: { id: string }[] } = await (
          await fetch(slides)
        ).json()
        await fetch('/api/sticky-notes/' + notes[0]!.id, { method: 'DELETE' })
      })
    })
}, 60_000)
