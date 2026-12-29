import type { Browser } from 'playwright'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { uploadFiles } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { openPage } from '../drops/test-browser'
import { seedPublic, signIn, testEnv } from '../publication/test-support'
import { openTestBrowser } from '../test-open-browser'
import { getPlatformProxy } from '../test-platform'
import { LONGEST } from './slide-opening'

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
  browser = await openTestBrowser(undefined, { withOpening: true })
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

/** The page never gives up waiting for the slides. */
function waitForEver(longest: number) {
  const { setTimeout } = window
  window.setTimeout = ((run: () => void, ms?: number) =>
    ms === longest ? 0 : setTimeout(run, ms)) as typeof window.setTimeout
}

const names = [1, 1]
const still = ['none', 'none']
const moves = ['opening-beat', 'opening-light']
const blank = { state: 'blank', sheet: 1, names, rest: [0, 0, 0], moves: still }
const lit = { state: 'lit', sheet: 0, names, rest: [0, 0, 0], moves }
const named = { state: 'named', sheet: 1, names, rest: [1, 1, 1], moves: still }
const whole = { state: 'whole', sheet: 0, names, rest: [1, 1, 1], moves }
const after = { ...whole, state: null, moves: still }

/** The page of the slides, which come once `slides` lets them. */
async function opened(slides?: Promise<void>) {
  const context = await browser.newContext({ locale: 'ja-JP' })
  await context.addInitScript(watch)
  await context.addInitScript(waitForEver, LONGEST)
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
  const { seen, close } = await opened(slides.promise)
  await expect.poll(seen).toEqual([blank, named])
  slides.resolve()
  await expect.poll(seen).toEqual([blank, named, whole, after])
  await close()

  // Those that are there in time are lit first. A slow machine may still have them late.
  const early = await opened()
  await expect.poll(async () => (await early.seen()).at(-1)).toEqual(after)
  const [, next] = await early.seen()
  expect(next).toEqual(next!.state === 'lit' ? lit : named)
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

  // A press on the blank slide is not for the slides, and brings all of the page.
  const never = await opened(new Promise(() => {}))
  await expect.poll(async () => (await never.seen()).at(0)?.state).toBe('blank')
  await never.page.locator('.stage').click()
  await expect.poll(async () => (await never.seen()).at(-1)).toEqual(after)
  await never.close()
}, 60_000)
