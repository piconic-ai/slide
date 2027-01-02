import { pageTold } from './test-page-nav'
import {
  chromium,
  firefox,
  webkit,
  type Browser,
  type Locator,
  type Page,
} from 'playwright'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { deployments } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { SLIDE_COLOURS } from '../decks/slide-colours'
import {
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { contrastOf, slideColours } from '../site/design-tokens'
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
  for (const slug of ['noted', 'plain', 'blank', 'read', 'first']) {
    const id = await seedPublic(env.DB, slug, 1, '猫の首輪に、加速度センサー')
    await store(env, id, 'index.html', Buffer.from(handwritten))
    await drizzle(env.DB)
      .update(deployments)
      .set({
        description: '加速度センサーを、猫の首輪に付けて、ひと月ためした記録。',
      })
      .where(eq(deployments.id, id))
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
        // Three lines, whatever letters there are.
        note: `${page} ページのメモ。\n`.repeat(3).trim(),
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
const label = pageTold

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

/** Chooses a tab under the title. A press before the page is awake does nothing. */
async function choose(tab: Locator) {
  const isChosen = async () => {
    if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click()
    return tab.getAttribute('aria-selected')
  }
  await expect.poll(isChosen).toBe('true')
}

/**
 * Tells whether a tab is chosen, and with it where the next key went, in the page or in
 * the slides: a press that chose nothing has been seen in CI, and not why (#1722).
 */
async function followKey(page: Page, tab: Locator) {
  for (const frame of page.frames())
    await frame.evaluate(() => {
      const heard = document.documentElement.dataset
      delete heard.key
      addEventListener(
        'keydown',
        ({ key, target }) => {
          const { tagName, textContent } = target as Element
          heard.key = `${key} at ${tagName} ${textContent?.trim().slice(0, 20)}`
        },
        { capture: true, once: true },
      )
    })
  return async () => {
    const isChosen = await tab.getAttribute('aria-selected')
    const keys = page.frames().map(async (frame) => {
      const key = await frame.evaluate(
        () => document.documentElement.dataset.key,
      )
      return `${frame === page.mainFrame() ? 'page' : 'slides'}: ${key}`
    })
    const way = await page.evaluate(() => {
      const { tagName, textContent } = document.activeElement!
      const focus = `${tagName} ${textContent?.trim().slice(0, 20)}`
      return `focus: ${focus}; address: ${location.pathname}`
    })
    return [isChosen, ...(await Promise.all(keys)), way].join('; ')
  }
}

/** A keyboard over the lower part of the window. The browsers of the tests have none. */
const bringKeys = (page: Page, seen: number) =>
  page.evaluate((height) => {
    const view = window.visualViewport!
    Object.defineProperty(view, 'height', { value: height })
    view.dispatchEvent(new Event('resize'))
  }, seen)

/** The colours of the words and of the ground of a part, as they are painted: one that
 *  is mixed is written in another way than a plain one. */
const coloursOf = (page: Page, part: string, pseudo?: string) =>
  page
    .locator(part)
    .first()
    .evaluate((element, pseudo) => {
      const paint = document.createElement('canvas').getContext('2d')!
      const { color, backgroundColor } = getComputedStyle(element, pseudo)
      const [words, ground] = [color, backgroundColor].map((colour) => {
        paint.clearRect(0, 0, 1, 1)
        paint.fillStyle = colour
        paint.fillRect(0, 0, 1, 1)
        const [r, g, b] = paint.getImageData(0, 0, 1, 1).data
        return `#${((r! << 16) | (g! << 8) | b!).toString(16).padStart(6, '0')}`
      })
      return { words: words!, ground: ground! }
    }, pseudo)

/** Whether nothing but white is painted at a point of the window. */
async function isWhite(page: Page, x: number, y: number) {
  const picture = await page.screenshot({
    clip: { x: Math.round(x), y: Math.round(y), width: 1, height: 1 },
  })
  return page.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (byte) => byte.charCodeAt(0))
    const paint = document.createElement('canvas').getContext('2d')!
    paint.drawImage(await createImageBitmap(new Blob([bytes])), 0, 0)
    return paint.getImageData(0, 0, 1, 1).data.every((part) => part === 255)
  }, picture.toString('base64'))
}

/** In any colour of the slides the words on the notes of a phone can be read, and a
 *  marker on them is seen (F48-AC160). */
async function expectReadable(page: Page) {
  const wear = (colours: string, isMarked: boolean) =>
    page.evaluate(
      ([colours, isMarked]) => {
        document.body.dataset.colours = colours
        for (const marker of document.querySelectorAll('.papers .marker'))
          marker.toggleAttribute('data-marked', isMarked)
      },
      [colours, isMarked] as const,
    )
  const own = await page.evaluate(() => document.body.dataset.colours!)
  for (const name of SLIDE_COLOURS) {
    await wear(name, true)
    const disc = slideColours[name]
    const grounds = []
    for (const sheet of ['[data-here]', ':not([data-here])']) {
      const paper = await coloursOf(page, `.papers > ${sheet}`)
      const marker = await coloursOf(page, `.papers > ${sheet} .marker`)
      for (const { words, ground } of [paper, marker])
        expect(contrastOf(words, ground), name).toBeGreaterThanOrEqual(4.5)
      expect(marker.ground, name).not.toBe(paper.ground)
      grounds.push(paper.ground)
    }
    expect(grounds[0], name).toBe(disc)
    expect([disc, '#ffffff'], name).not.toContain(grounds[1])
  }
  await wear(own, false)
}

/** Waits until the page has not moved for some frames. */
const expectStill = (page: Page) =>
  expect
    .poll(() =>
      page.evaluate(async () => {
        const at = window.scrollY
        for (let frame = 0; frame < 12; frame++)
          await new Promise(requestAnimationFrame)
        return window.scrollY === at
      }),
    )
    .toBe(true)

/** Moves the page by so much, at once. */
const movePage = (page: Page, by: number) =>
  page.evaluate(
    (top) => window.scrollBy({ top, behavior: 'instant' }),
    Math.round(by),
  )

/** Reads on, for the tabs to come (F03-AC285), and goes back to the top. */
async function readOn(page: Page) {
  await movePage(page, 40)
  const place = () =>
    page.locator('.notes-tabs').evaluate((el) => getComputedStyle(el).translate)
  await expect.poll(place).toBe('none')
  await movePage(page, -40)
}

/** Turns the slides by a note of another page. */
async function turnTo(page: Page, number: number) {
  const name = `${number} ページの付箋へ`
  await page.getByRole('link', { name, exact: true }).click()
  await expect.poll(() => label(page)).toBe(`${number}/24`)
}

/** The upper notes of a phone lie over the disc, and white goes on round them
 *  (F48-AC160). */
async function expectApart(page: Page) {
  // The page stands still wherever it is measured.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await turnTo(page, 1)
  await movePage(page, (await box(page.locator('.stage'))).y)
  const row = await box(page.locator('.viewer-nav'))
  const edge = row.y + row.height
  // Under the tabs, and as it goes under the row of pages and is cut off there.
  for (const under of [40, -20]) {
    await movePage(page, (await box(here(page))).y - edge - under)
    const { x, y, width } = await box(here(page))
    expect(y).toBeCloseTo(edge + under, 0)
    const top = Math.max(y, edge + 5)
    for (const [toRight, down, isEdge] of [
      [-20, -9, false],
      [-20, -3, true],
      [2, 2, true],
      [9, 2, false],
    ] as const)
      expect(
        await isWhite(page, x + width + toRight, top + down),
        `${toRight}, ${down} from the upper right corner, ${under} under the row`,
      ).toBe(isEdge)
  }
  await turnTo(page, 12)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
}

/** What fills the window from where the slides and their pages stand does so over the
 *  notes too, though the slides are held there (F48-AC162). */
async function expectWindowFilled(page: Page) {
  const slides = page.locator('.stage')
  const at = (x: number, y: number) =>
    page.evaluate(
      ([x, y]) => {
        const part = document.elementFromPoint(x!, y!)
        return part?.closest('.reading-screen') ? 'pages' : part?.id
      },
      [x, y],
    )
  const everywhere = async () =>
    new Set([await at(12, 12), await at(200, 300), await at(60, 640)])
  await page.locator('.viewer-vertical-trigger').click()
  await expect.poll(everywhere).toEqual(new Set(['pages']))
  // One turns them in full screen, and comes back to the notes of another page. The row
  // of pages is behind the slides, and the focus would move the page to it.
  await page.locator('.reading-switch').click()
  await page
    .getByRole('slider')
    .evaluate((slider) => slider.focus({ preventScroll: true }))
  await page.keyboard.press('Home')
  // The label is hidden there.
  await expect.poll(() => label(page)).toBe('1/24')
  await page.goBack()
  await expect.poll(async () => (await box(slides)).y).toBe(0)
  const row = await box(page.locator('.viewer-nav'))
  await expect
    .poll(async () => (await box(here(page))).y)
    .toBeGreaterThanOrEqual(row.y + row.height)
  await turnTo(page, 12)
  // As on an iPhone held sideways, which has no full screen for a frame.
  const fill = (isFull: boolean) =>
    page
      .locator('#deck')
      .evaluate(
        (frame, isFull) =>
          frame.toggleAttribute('data-pseudo-fullscreen', isFull),
        isFull,
      )
  await fill(true)
  expect(await everywhere()).toEqual(new Set(['deck']))
  await fill(false)
  expect((await box(slides)).y).toBe(0)
}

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

test('F48-AC112, F48-AC137, F48-AC130, F03-AC293, F48-AC143: Given a reader with many notes on slides, When they open on wide screens of several sizes, Then the slides make room for all of them on the disc, over the button, and nothing comes over the slides', async () => {
  await withPage('noted/12', [1280, 720], async (page) => {
    await expect.poll(() => label(page)).toBe('12/24')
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
      await expect.poll(() => label(page)).toBe('12/24')
      expect(await notes(page).count()).toBe(NOTED.length)
      expect(await page.getByRole('tab').count(), at).toBe(0)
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
    await expect.poll(() => label(page)).toBe('24/24')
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

test('F48-AC153, F48-AC162, F48-AC160, F48-AC155, F48-AC157, F48-AC130: Given a reader with many notes on slides, When they open on screens that are not wide, the notes are chosen and read to the last, the phone is turned and one writes, Then only the words were there before, and all notes come in their place, under a title and a disc that stay as they are, with the slides in sight all the while', async () => {
  await withPage('noted/12', [390, 664], async (page) => {
    const [about, own] = ['概要', '付箋'].map((name) =>
      page.getByRole('tab', { name, exact: true }),
    )
    const words = page.locator('.slide-about')
    /** What the tabs leave as it is: where it is from the slides on, and its colours. */
    const aboveNotes = () =>
      page.evaluate(() => {
        const rect = (part: string) =>
          document.querySelector(part)!.getBoundingClientRect()
        const slides = rect('.stage')
        const places = ['.viewer-nav', '.viewer-title', '.notes-tabs'].map(
          (part) => {
            const { x, y, width, height } = rect(part)
            const place = [x - slides.x, y - slides.y, width, height]
            // The height of the slides ends with some eighths of a pixel.
            return [part, ...place.map((side) => Math.round(side * 8) / 8)]
          },
        )
        const styleOf = (part: string, pseudo?: string) =>
          getComputedStyle(document.querySelector(part)!, pseudo)
        const disc = styleOf('.slide-discs', '::after')
        return {
          places,
          disc: [disc.left, disc.top, disc.width, disc.backgroundColor],
          grounds: ['.viewer-nav', '.slide-head'].map(
            (part) => styleOf(part).backgroundColor,
          ),
        }
      })
    const slides = page.locator('.stage')
    /** Where what is held at the upper edge of the window ends. */
    const edge = async () => {
      const row = await box(page.locator('.viewer-nav'))
      return row.y + row.height
    }
    const isSeen = async (note: Locator) => {
      const { y, height } = await box(note)
      return y >= (await edge()) && y + height <= page.viewportSize()!.height
    }
    for (const [width, height] of [
      [390, 664],
      [320, 568],
      [600, 820],
      [820, 1180],
      [844, 390],
    ] as const) {
      const at = `${width}x${height}`
      await page.setViewportSize({ width, height })
      await page.reload()
      await expect.poll(() => label(page)).toBe('12/24')
      await readOn(page)
      expect(await about!.getAttribute('aria-selected'), at).toBe('true')
      expect(await here(page).isVisible(), at).toBe(false)
      expect(await words.isVisible(), at).toBe(true)
      const overview = await aboveNotes()
      // Any title is broken alike with the one and the other, but in Firefox for one
      // that has no place to break.
      const others = ['Some longer words '.repeat(12)]
      if (process.env.BROWSER !== 'firefox') others.push('M'.repeat(200))
      const heights = () =>
        page.locator('.viewer-title h1').evaluate((heading, others) => {
          const own = heading.textContent
          const all = [own, ...others].map((words) => {
            heading.textContent = words
            return Math.round(heading.getBoundingClientRect().height)
          })
          heading.textContent = own
          return all
        }, others)
      const before = await heights()

      await choose(own!)
      expect(await here(page).isVisible(), at).toBe(true)
      expect(await notes(page).locator('visible=true').count(), at).toBe(
        NOTED.length,
      )
      expect(await words.isVisible(), at).toBe(false)
      expect(await heights(), at).toEqual(before)
      const isSideways = height < 480
      if (!isSideways) {
        // That of the page in view is seen, however many there are before it, and the
        // slides are over it.
        await expect.poll(() => isSeen(here(page)), { message: at }).toBe(true)
        expect((await box(slides)).y, at).toBe(0)
      }
      const n = await box(here(page))
      const button = await box(page.locator('.sticky-trigger'))
      expect(n.x + n.width, at).toBeLessThanOrEqual(button.x)
      // The curve that the title goes along breaks none of them, the first neither.
      const [first, other] = await page.evaluate(() => {
        const [first, other] = document.querySelectorAll('.papers > li')
        const parts = [first!, other!].map((note) => {
          const words = note.querySelector('.marker')!
          const own = words.textContent
          words.textContent = 'M'.repeat(300)
          const { height } = note.getBoundingClientRect()
          words.textContent = own
          return height
        })
        return parts
      })
      expect(first, at).toBe(other)
      expect(await pastTheWindow(page), at).toBeLessThanOrEqual(0)
      // One reads on to the last of them by moving the page. Nothing comes after it.
      await movePage(page, 9999)
      const last = await box(notes(page).last())
      expect(height - last.y - last.height, at).toBeCloseTo(24, 0)
      const { x, y, width: across, height: high } = await box(slides)
      if (isSideways) expect(y + high, at).toBeLessThan(0)
      else {
        expect(y, at).toBe(0)
        expect(await isSeen(notes(page).last()), at).toBe(true)
        // They go by under the slides.
        const over = await page.evaluate(
          ([x, y]) => document.elementFromPoint(x!, y!)?.id,
          [x + across / 3, high / 2],
        )
        expect(over, at).toBe('deck')
      }
      await movePage(page, -9999)
      expect(await aboveNotes(), at).toEqual(overview)
      const wayOfKey = await followKey(page, about!)
      await own!.press('ArrowLeft')
      await expect.poll(wayOfKey, { message: at }).toMatch(/^true/)
      expect(await words.isVisible(), at).toBe(true)
      expect(await page.locator('.site-footer').isVisible(), at).toBe(true)
      // The tab puts them away.
      await page.locator('.more-menu > summary').click()
      const away = page.getByRole('button', { name: '付箋をしまう' })
      expect(await away.count(), at).toBe(0)
      await page.locator('.more-menu > summary').click()
      expect(await here(page).isVisible(), at).toBe(false)
    }
    // Held sideways one has read on down the page.
    await choose(own!)
    await notes(page).last().scrollIntoViewIfNeeded()
    expect((await box(slides)).y).toBeLessThan(-200)
    await page.setViewportSize({ width: 390, height: 664 })
    await expect.poll(async () => (await box(slides)).y).toBe(0)
    // Safari paints the room behind the clock with the only background colour of what is
    // at the upper edge. Where there is none, the slide goes on there.
    const colours = () =>
      page.evaluate(() =>
        ['.stage', '.stage > iframe'].map(
          (part) =>
            getComputedStyle(document.querySelector(part)!).backgroundColor,
        ),
      )
    expect(await colours()).toEqual(['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)'])
    // Colours that the reader chose leave out what is drawn in place of one, and the
    // notes would show through slides without a ground of their own.
    await page.emulateMedia({ forcedColors: 'active' })
    if (await page.evaluate(() => matchMedia('(forced-colors)').matches))
      expect((await colours())[0]).toBe('rgb(255, 255, 255)')
    await page.emulateMedia({ forcedColors: 'none' })
    await expectReadable(page)
    await expectApart(page)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await expectWindowFilled(page)

    // As the words come back the slides stay, and the title is under them again. So it is
    // with few words and the lowest of footers.
    await page.evaluate(() => {
      const low = new CSSStyleSheet()
      low.replaceSync('.site-footer { height: 80px; overflow: hidden }')
      document.adoptedStyleSheets.push(low)
    })
    await movePage(page, (await box(own!)).y - (await edge()) - 4)
    expect((await box(page.locator('.viewer-title'))).y).toBeLessThan(
      await edge(),
    )
    await about!.click()
    await expect.poll(() => words.isVisible()).toBe(true)
    expect((await box(slides)).y).toBeCloseTo(0, 0)
    expect((await box(page.locator('.viewer-title'))).y).toBeGreaterThan(
      await edge(),
    )
    // Also from a page that is still on its way to the notes, before the slides are at
    // the edge and after that. It goes no further.
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    for (const isThere of [false, true]) {
      await movePage(page, -9999)
      await page.evaluate(async (isThere) => {
        const tabs = document.querySelectorAll<HTMLElement>('[role="tab"]')
        const slides = document.querySelector('.stage')!
        const isOnTheWay = () =>
          isThere ? slides.getBoundingClientRect().top <= 0 : window.scrollY > 0
        tabs[1]!.click()
        while (!isOnTheWay()) await new Promise(requestAnimationFrame)
        tabs[0]!.click()
      }, isThere)
      await expectStill(page)
      const { y } = await box(slides)
      if (isThere) expect(y).toBeCloseTo(0, 0)
      else expect(y).toBeGreaterThan(-1)
    }
    // And if one presses a note of another page meanwhile, that one is seen.
    await movePage(page, -9999)
    await page.evaluate(async () => {
      document.querySelectorAll<HTMLElement>('[role="tab"]')[1]!.click()
      const note = document.querySelector<HTMLElement>(
        '.papers a:not([hidden])',
      )!
      // It can be pressed as soon as the page has moved it into the window.
      const isThere = () =>
        window.scrollY > 0 &&
        note.getBoundingClientRect().bottom <= window.innerHeight
      while (!isThere()) await new Promise(requestAnimationFrame)
      note.click()
    })
    await expect.poll(() => label(page)).toBe('1/24')
    await expectStill(page)
    expect(await isSeen(here(page))).toBe(true)
    await turnTo(page, 12)

    // The page is turned while one writes: the note is of the page before, and is seen.
    const next = page.getByRole('button', { name: '次のページ' })
    await next.click()
    await expect.poll(() => label(page)).toBe('13/24')
    await bringOut(page)
    await page.keyboard.type('めくってから貼る')
    await next.click()
    await expect.poll(() => label(page)).toBe('14/24')
    await page.getByRole('button', { name: '貼る' }).click()
    const late = notes(page).filter({ hasText: 'めくってから貼る' })
    await expect.poll(() => isSeen(late)).toBe(true)
    // From then on those of the page in view are, and move by themselves.
    await page.getByRole('slider').press('Home')
    await expect.poll(() => label(page)).toBe('1/24')
    await expect.poll(() => isSeen(here(page))).toBe(true)
    expect(await isSeen(late)).toBe(false)
    // On paper the words come after them.
    await page.emulateMedia({ media: 'print' })
    expect(await words.isVisible()).toBe(true)
    expect(await here(page).isVisible()).toBe(true)
    await env.DB.exec('DELETE FROM sticky_notes WHERE page = 13')
  })
}, 60_000)

test('F48-AC153, F48-AC155, F48-AC156: Given slides without notes on a phone, When the first is stuck, deleted and brought back, and the pages are turned, Then the tabs come with it and show it, go with it, and come back', async () => {
  // A link that asked for the notes on them, which are gone by now.
  await withPage('first/3#notes', [390, 664], async (page) => {
    await expect.poll(() => label(page)).toBe('3/24')
    const tabs = page.getByRole('tab')
    const chosen = page.locator('[role="tab"][aria-selected="true"]')
    const words = page.locator('.slide-about')
    expect(await tabs.count()).toBe(0)
    expect(await words.isVisible()).toBe(true)
    await bringOut(page)
    await page.keyboard.type('はじめの 1 枚')
    await page.getByRole('button', { name: '貼る' }).click()
    await expect.poll(() => chosen.allInnerTexts()).toEqual(['付箋'])
    const memo = here(page).locator('.marker')
    await expect.poll(() => memo.allInnerTexts()).toEqual(['はじめの 1 枚'])
    expect(await words.isVisible()).toBe(false)
    // It stays chosen as the slides are turned.
    await page.getByRole('button', { name: '次のページ' }).click()
    await expect.poll(() => label(page)).toBe('4/24')
    await page.getByRole('link', { name: '3 ページの付箋へ' }).click()
    await expect.poll(() => label(page)).toBe('3/24')
    expect(await chosen.allInnerTexts()).toEqual(['付箋'])

    await page.getByRole('button', { name: '付箋の操作' }).click()
    await page.getByRole('menuitem', { name: '削除' }).click()
    await expect.poll(() => tabs.count()).toBe(0)
    expect(await words.isVisible()).toBe(true)
    await page.getByRole('button', { name: '元に戻す' }).click()
    await expect.poll(() => chosen.allInnerTexts()).toEqual(['付箋'])
    expect(await memo.isVisible()).toBe(true)
    // The next time they open with the words.
    await page.reload()
    await expect.poll(() => label(page)).toBe('3/24')
    expect(await chosen.allInnerTexts()).toEqual(['概要'])
    expect(await memo.isVisible()).toBe(false)
  })
}, 60_000)

test('F48-AC101, F48-AC160, F48-AC156, F48-AC157, F48-AC137: Given notes on many pages, or none yet, When one of another page is pressed, the slides are turned, all are put away, and two notes are stuck on one page and deleted, Then the page and the notes follow each other, and the slides make room and take it back', async () => {
  await withPage('noted/3', [1280, 720], async (page) => {
    await expect.poll(() => label(page)).toBe('3/24')
    expect(await here(page).innerText()).toContain('3 ページのメモ')
    await page.getByRole('link', { name: '6 ページの付箋へ' }).click()
    await expect.poll(() => label(page)).toBe('6/24')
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
    await expect.poll(() => label(page)).toBe('8/24')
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
    await expect.poll(() => label(page)).toBe('3/24')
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
    await expect.poll(() => label(page)).toBe('6/24')
    // The page knows that the slides have the focus before the browser sends the keys
    // there. The slides know it once it does.
    const inSlides = async () => {
      const slides = page.frames().find((frame) => frame.parentFrame())
      return (await slides?.evaluate(() => document.hasFocus())) ?? false
    }
    await expect.poll(inSlides).toBe(true)
    await page.keyboard.press('ArrowRight')
    await expect.poll(() => label(page)).toBe('7/24')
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
    await expect.poll(() => label(page)).toBe('8/24')
  })
}, 60_000)

test('F48-AC116, F48-AC117, F48-AC118, F48-AC156, F48-AC161, F48-AC146: Given the note of the page in view, When it is marked, copied, edited and deleted from its menu, Then each is done, with the focus where one goes on, and the marker is still there after a reload', async () => {
  await withPage('noted/3', [1280, 720], async (page) => {
    await expect.poll(() => label(page)).toBe('3/24')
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
    await expect.poll(() => label(page)).toBe('3/24')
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

test('F48-AC107, F48-AC109, F48-AC110, F48-AC123, F48-AC162: Given a wide screen, and a phone with its keyboard to which its reader is back from signing in, When the sheet is out, Then it stands by its button, on a strip that is all that is coloured on the phone, and covers neither the slides nor their pages, which can be turned, and a draft that was given up can be had back', async () => {
  for (const [path, width, height, seen, slides] of [
    ['blank/3', 1280, 720, 720, 84],
    ['blank/3?sticky=new', 390, 664, 374, 0],
  ] as const)
    await withPage(path, [width, height], async (page) => {
      await expect.poll(() => label(page)).toBe('3/24')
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
      if (seen < height) {
        const row = await box(page.locator('.viewer-nav'))
        expect(await isWhite(page, 4, row.y + 10)).toBe(true)
        expect(await isWhite(page, 4, s.y + 10)).toBe(false)
      }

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
