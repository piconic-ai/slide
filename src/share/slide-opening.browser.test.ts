import type { Browser } from 'playwright'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { uploadFiles } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { openPage } from '../drops/test-browser'
import { seedPublic, signIn, testEnv } from '../publication/test-support'
import { openTestBrowser } from '../test-open-browser'
import { getPlatformProxy } from '../test-platform'
import { HOLD, LATE, LONGEST } from './slide-opening'

// The pages are from `pnpm build`; CI builds before testing.
const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env
const SLIDES = `<!doctype html><title>Talk</title><h1>Page 1</h1><script>
  addEventListener('click', () => (document.querySelector('h1').textContent = 'Pressed'))</script>`

let browser: Browser
beforeAll(async () => {
  await applyMigrations(db)
  await signIn(env)
  const id = await seedPublic(db, 'talk', 1, 'Talk')
  const key = `${id}/0/lease`
  await platform.env.UPLOADS.put(key, SLIDES)
  await drizzle(db)
    .insert(uploadFiles)
    .values({
      deployment_id: id,
      id: '0',
      path: 'index.html',
      size: SLIDES.length,
      sha256: 'a'.repeat(64),
      media_type: 'text/html; charset=utf-8',
      object_key: key,
    })
  browser = await openTestBrowser(undefined, {
    withOpening: true,
    // The slides are drawn along with their page, as in Chrome on many a phone. They tell
    // less of it than in a process of their own.
    chromiumArgs: ['--disable-site-isolation-trials'],
  })
}, 60_000)
afterAll(async () => {
  await browser?.close()
  await platform.dispose()
}, 60_000)

type Seen = Readonly<{
  state: string | null
  /** The blank sheet over the slides, whose slides they are, and all else. */
  sheet: number
  names: number[]
  rest: number[]
  /** How the discs and the slides move. */
  moves: string[]
}>
type Watched = Window & { seen: Seen[]; look: () => Seen }

/** Keeps what was seen last in each state of the opening, from the first picture on. */
function watch() {
  if (window !== top) return
  const styleOf = (part: string, pseudo?: string) =>
    getComputedStyle(document.querySelector(part)!, pseudo)
  const opacity = (part: string, pseudo?: string) =>
    Number(styleOf(part, pseudo).opacity)
  const look = (): Seen => {
    const { content } = styleOf('.stage', '::after')
    return {
      state: document.documentElement.getAttribute('data-opening'),
      sheet: content === 'none' ? 0 : opacity('.stage', '::after'),
      names: ['.author-link', '.viewer-title'].map((part) => opacity(part)),
      rest: ['.site-header', '.viewer-actions', '.viewer-nav'].map((part) =>
        opacity(part),
      ),
      moves: [
        styleOf('.slide-discs', '::before').animationName,
        styleOf('.stage iframe').animationName,
      ],
    }
  }
  const seen: Seen[] = []
  Object.assign(window, { seen, look })
  const tick = () => {
    if (document.querySelector('.viewer-title')) {
      const now = look()
      if (seen.at(-1)?.state === now.state) seen.pop()
      seen.push(now)
    }
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

/** What the page would do after so long never happens. */
function waitForEver(times: number[]) {
  const { setTimeout } = window
  window.setTimeout = ((run: () => void, ms?: number) =>
    times.includes(ms!) ? 0 : setTimeout(run, ms)) as typeof window.setTimeout
}

const names = [1, 1]
const still = ['none', 'none']
const moves = ['opening-beat', 'opening-light']
const blank = { state: 'blank', sheet: 1, names, rest: [0, 0, 0], moves: still }
/** The sheet is on its way, and all else in the state after that. */
const lit = {
  state: 'lit',
  sheet: expect.any(Number),
  names,
  rest: [0, 0, 0],
  moves,
}
const named = { state: 'named', sheet: 1, names, rest: [1, 1, 1], moves: still }
const after = { state: null, sheet: 0, names, rest: [1, 1, 1], moves: still }
const whole = {
  state: 'whole',
  sheet: 0,
  names,
  rest: expect.anything(),
  moves,
}

/** The slides wait for their translation, as those do that the server marks. */
function waitForTranslation() {
  const frames = new MutationObserver(() => {
    const frame = document.querySelector('.stage iframe')
    if (!frame) return
    frames.disconnect()
    frame.setAttribute('data-translation-hold', '')
  })
  frames.observe(document, { childList: true, subtree: true })
  addEventListener('message', ({ data }) => {
    if (data?.type === 'slide:shown') Object.assign(window, { areDrawn: true })
  })
}

/** The page of the slides, which come once `slides` lets them. */
async function opened({
  slides,
  never = [LONGEST],
  isWaiting = false,
}: { slides?: Promise<void>; never?: number[]; isWaiting?: boolean } = {}) {
  const context = await browser.newContext({ locale: 'ja-JP', hasTouch: true })
  await context.addInitScript(watch)
  await context.addInitScript(waitForEver, never)
  if (isWaiting) await context.addInitScript(waitForTranslation)
  const { page } = await openPage(browser, env, '/@owner/talk', {
    context,
    contentHost: 'content.example',
    waitUntil: 'commit',
    hold: (_method, path) => (path === '/' ? slides : undefined),
  })
  return {
    page,
    seen: () => page.evaluate(() => (window as unknown as Watched).seen),
    close: () => context.close(),
  }
}

test('F03-AC286, F03-AC287: Given slides that come late, When their page is opened by its address, Then it begins with a blank slide and whose it is, all else comes without them, and once they are drawn they are lit', async () => {
  const slides = Promise.withResolvers<void>()
  const { seen, close } = await opened({ slides: slides.promise })
  await expect.poll(seen).toEqual([blank, named])
  slides.resolve()
  await expect.poll(seen).toEqual([blank, named, whole, after])
  await close()

  // Those that are there in time are lit first. On a slow machine none would be.
  const inTime = [LATE, LONGEST]
  const early = await opened({ never: inTime })
  await expect.poll(early.seen).toEqual([blank, lit, whole, after])
  // The sheet over them takes a press.
  const heading = early.page.frameLocator('#deck').locator('h1')
  const { x, y } = (await early.page.locator('.stage').boundingBox())!
  const root = early.page.locator('html')
  await root.evaluate((html) => html.setAttribute('data-opening', 'blank'))
  await early.page.mouse.click(x + 40, y + 40)
  expect(await heading.textContent()).toBe('Page 1')
  await root.evaluate((html) => html.removeAttribute('data-opening'))
  await early.page.mouse.click(x + 40, y + 40)
  await expect.poll(() => heading.textContent()).toBe('Pressed')
  await early.close()

  // Those that wait for their translation tell that they are drawn, unseen as they are, and
  // are lit once they have it.
  const foreign = await opened({ never: inTime, isWaiting: true })
  await expect
    .poll(() => foreign.page.evaluate(() => 'areDrawn' in window))
    .toBe(true)
  const states = async () => (await foreign.seen()).map(({ state }) => state)
  expect(await states()).toEqual(['blank'])
  await foreign.page
    .locator('#deck')
    .evaluate((frame) => frame.removeAttribute('data-translation-hold'))
  await expect.poll(states).toEqual(['blank', 'lit', 'whole', null])
  await foreign.close()

  // Whoever is at it while it is blank has all of the page at once: by a touch, which is
  // not for the button that comes with it, and by a key, which the slides have.
  const stay = [HOLD, LATE, LONGEST]
  const touched = await opened({ never: stay })
  await expect.poll(async () => (await touched.seen()).at(-1)).toEqual(blank)
  // On paper all of it is there in any case.
  await touched.page.emulateMedia({ media: 'print' })
  expect(
    await touched.page.evaluate(() => (window as unknown as Watched).look()),
  ).toMatchObject({ state: 'blank', sheet: 0, names, rest: [1, 1, 1] })
  await touched.page.emulateMedia({ media: null })
  const share = touched.page.locator('details.share-menu')
  const isOpen = () => share.evaluate((menu: HTMLDetailsElement) => menu.open)
  const at = (await share.locator('summary').boundingBox())!
  const touch = () =>
    touched.page.touchscreen.tap(at.x + at.width / 2, at.y + at.height / 2)
  await touch()
  await expect.poll(async () => (await touched.seen()).at(-1)).toEqual(after)
  expect(await isOpen()).toBe(false)
  await touch()
  await expect.poll(isOpen).toBe(true)
  await touched.close()

  const typed = await opened({ never: stay })
  await typed.page.frameLocator('#deck').locator('h1').waitFor()
  await expect.poll(async () => (await typed.seen()).at(-1)).toEqual(blank)
  await expect
    .poll(() => typed.page.evaluate(() => document.activeElement?.id))
    .toBe('deck')
  await typed.page.keyboard.press('ArrowRight')
  await expect.poll(async () => (await typed.seen()).at(-1)).toEqual(after)
  await typed.close()
}, 60_000)
