import { drizzle } from 'drizzle-orm/d1'
import {
  chromium,
  type Browser,
  type BrowserContextOptions,
  type Frame,
  type FrameLocator,
  type Page,
  type Route,
} from 'playwright'
import { afterAll, beforeAll, expect } from 'vitest'
import server from '../app/routes'
import { keepArticle } from '../articles/store'
import { uploadFiles } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { openTestBrowser } from '../test-open-browser'
import { getPlatformProxy } from '../test-platform'
import { parseInventoryStructure } from '../uploads/inventory'
import { ALL_TOOLS, builtOf } from './test-tool-output'

async function sha256Hex(bytes: Buffer) {
  const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes))
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('')
}

/** Stores a built output as a finished upload would: real sizes, hashes, types. */
async function store(env: Env, id: string, built: Map<string, Buffer>) {
  const inventory = parseInventoryStructure({
    entry: 'index.html',
    files: await Promise.all(
      [...built].map(async ([path, bytes]) => ({
        path,
        size: bytes.byteLength,
        sha256: await sha256Hex(bytes),
      })),
    ),
  })
  for (const [index, file] of inventory.files.entries()) {
    const key = `${id}/${index}/lease`
    await env.UPLOADS.put(key, built.get(file.path)!)
    await drizzle(env.DB)
      .insert(uploadFiles)
      .values({
        deployment_id: id,
        id: String(index),
        path: file.path,
        size: file.size,
        sha256: file.sha256,
        media_type: file.mediaType,
        object_key: key,
      })
  }
}

/** A piece of HTML with no document around it: served with no page script (F03-AC153). */
export const PIECE = 'piece'

/**
 * The Worker with the slides of these tools published, and a browser to read
 * them in. Each slide has an article with its pages 3 and 5 as images
 * (F03-AC193). Call it at the top of a test file: it sets up and cleans up.
 */
export async function realTools(slugs: readonly string[]) {
  const platform = await getPlatformProxy<Env>({ persist: false })
  const db = platform.env.DB
  const open = { limit: async () => ({ success: true }) }
  const env = {
    ...testEnv(platform.env),
    CONTENT_ORIGIN: 'https://content.example',
    VIEWER_RATE_LIMITER: open,
    CONTENT_RATE_LIMITER: open,
  } as unknown as Env
  /** The version each slide was stored as, by slug. */
  const deployments = new Map<string, string>()
  /** What the Worker is still answering: the platform stays until it is done (#1592). */
  const answers = new Set<Promise<void>>()
  let browser: Browser

  const builtBy = (slug: string) => {
    if (slug === PIECE)
      return new Map([['index.html', Buffer.from('<h1>piece</h1>')]])
    const tool = ALL_TOOLS.find((tool) => tool.slug === slug)
    if (!tool) throw new Error(`No fixture is called ${slug}`)
    return builtOf(tool)
  }

  beforeAll(async () => {
    await applyMigrations(db)
    await signIn(env)
    for (const [index, slug] of slugs.entries()) {
      const id = await seedPublic(db, slug, index + 1, slug)
      await store(platform.env, id, await builtBy(slug))
      deployments.set(slug, id)
      await keepArticle(db, {
        deckId: slug,
        status: 'published',
        citations: [],
        now: 5,
        body: [
          '# Notes',
          `${TEST_ORIGIN}/@owner/${slug}/3`,
          `${TEST_ORIGIN}/@owner/${slug}/5`,
        ].join('\n\n'),
      })
    }
    browser = await openTestBrowser(chromium)
  })
  afterAll(async () => {
    await browser?.close()
    await Promise.allSettled(answers)
    await platform.dispose()
  })

  async function withPage(
    use: (page: Page) => Promise<void>,
    options?: BrowserContextOptions,
    environment = env,
  ) {
    const context = await browser.newContext(options)
    try {
      const serve = serveWith(environment)
      await context.route('**/*', (route) => {
        const answer = serve(route).finally(() => answers.delete(answer))
        answers.add(answer)
        return answer
      })
      await use(await context.newPage())
    } finally {
      await context.close()
    }
  }

  /** A page whose clock the test can move on: see `later`. */
  const withClock = (use: (page: Page) => Promise<void>) =>
    withPage(async (page) => {
      await page.clock.install()
      await use(page)
    })

  return { env, deployments, withPage, withClock }
}

/**
 * Moves the clock of a page made by `withClock` on, in its frames too. Slides
 * that would move by themselves a while after they show a page do so here, and
 * the test need not wait for it. Then every frame draws twice: a change of the
 * fragment reaches the slides only in a task of its own.
 *
 * It waits for no answer of the network. Turn a page after it: a move that comes
 * later than this shows in where that ends.
 */
export async function later(page: Page, ms: number) {
  await page.clock.runFor(ms)
  await Promise.all(
    page.frames().map((frame) =>
      frame
        .evaluate(
          () =>
            new Promise<void>((resolve) =>
              requestAnimationFrame(() =>
                requestAnimationFrame(() => resolve()),
              ),
            ),
        )
        // A frame may go while it is asked.
        .catch(() => {}),
    ),
  )
}

const isServed = (url: URL) =>
  url.hostname === 'slide.example' || url.hostname.endsWith('.content.example')

/** Answers browser requests with the Worker, as Cloudflare would. */
const serveWith = (environment: Env) => async (route: Route) => {
  const request = route.request()
  const url = new URL(request.url())
  if (!isServed(url)) return route.abort()
  const headers = await request.allHeaders()
  // Pass built modules through Miniflare's local asset proxy.
  if (url.origin === TEST_ORIGIN && request.resourceType() === 'script')
    delete headers.origin
  if (request.isNavigationRequest() && request.frame().parentFrame())
    headers['sec-fetch-dest'] ??= 'iframe'
  const response = await server.fetch(
    new Request(url, {
      method: request.method(),
      headers,
      body: request.postData() ?? undefined,
      redirect: 'manual',
    }),
    environment,
  )
  await route.fulfill({
    status: response.status,
    headers: Object.fromEntries(response.headers),
    body: Buffer.from(await response.arrayBuffer()),
  })
}

export const WORDS = ['alpha', 'bravo', 'charlie', 'delta', 'echo']

/** Which pages' words are on show in the slides' frame. */
export async function wordsShown(deck: FrameLocator) {
  const text = await deck.locator('body').innerText()
  return WORDS.filter((word) => text.includes(word))
}

/** Where the slides' frame is, without its origin. */
export const frameAt = (page: Page) => {
  const url = new URL(
    page
      .frames()
      .find((frame) => frame.url().includes('.content.example'))!
      .url(),
  )
  return url.pathname + url.search + url.hash
}

/**
 * Until the browser has moved the focus into the slides: a key pressed before that
 * goes to the page around them, however long after `focus()` has returned.
 */
export const focusIn = (slides: Frame) =>
  expect.poll(() => slides.evaluate(() => document.hasFocus())).toBe(true)

/** Presses a key as the reader does: the frame holds the focus. */
export async function pressInDeck(page: Page, key: string) {
  await page.locator('iframe#deck').focus()
  const slides = page
    .frames()
    .find((frame) => frame.url().includes('.content.example'))!
  await slides.evaluate(() => window.focus())
  await focusIn(slides)
  await page.keyboard.press(key)
}

export const addressOf = (page: Page) => new URL(page.url()).pathname

/** The slide on show in reveal.js, by the words in its text. */
export const revealShown = (deck: FrameLocator) =>
  deck
    .locator('.reveal .slides section.present')
    .last()
    .innerText()
    // The theme sets capitals.
    .then((text) => text.toLowerCase())

/** Which pages' words are on show in a frame. */
export async function wordsIn(frame: Frame) {
  const text = await frame
    .locator('body')
    .innerText()
    .catch(() => '')
  return WORDS.filter((word) => text.includes(word))
}

/** How many pages the slides told the viewer they have; null for nothing told. */
export const totalTold = (page: Page) =>
  page.locator('.viewer').getAttribute('data-slide-total')
