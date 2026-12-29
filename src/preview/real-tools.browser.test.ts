import { pageReady, stylesApplied } from '../test-page-ready'
import { readdir, readFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { openTestBrowser } from '../test-open-browser'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import {
  chromium,
  type Browser,
  type BrowserContextOptions,
  type Frame,
  type FrameLocator,
  type Page,
  type Route,
} from 'playwright'
import { getPlatformProxy } from '../test-platform'
import { modelLines, readModelInput } from '../translations/test-model'
import server from '../app/routes'
import { keepArticle } from '../articles/store'
import { uploadFiles } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { DEFAULT_UPLOAD_LIMITS } from '../uploads/limits'
import { parseInventoryStructure } from '../uploads/inventory'
import {
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'

// Slides built by real tools, kept as they came out of the tool
// (scripts/fixtures/tools/<tool>/, with the source and how to rebuild).
// The viewer's page handling is checked on them, not on a hand-written
// imitation of what a tool does (#694).
const TOOLS_DIR = 'scripts/fixtures/tools'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const orm = drizzle(db)
const open_ = { limit: async () => ({ success: true }) }
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
  VIEWER_RATE_LIMITER: open_,
  CONTENT_RATE_LIMITER: open_,
} as unknown as Env

/** Every file of a built tool output, by its path in the upload. */
async function readBuilt(dir: string): Promise<Map<string, Buffer>> {
  const files = new Map<string, Buffer>()
  const walk = async (current: string) => {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const path = join(current, entry.name)
      if (entry.isDirectory()) await walk(path)
      else
        files.set(
          relative(dir, path).split(sep).join('/'),
          await readFile(path),
        )
    }
  }
  await walk(dir)
  return files
}

async function sha256Hex(bytes: Buffer) {
  const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes))
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('')
}

/** Stores a built output as a finished upload would: real sizes, hashes, types. */
async function store(id: string, built: Map<string, Buffer>) {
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
    await platform.env.UPLOADS.put(key, built.get(file.path)!)
    await orm.insert(uploadFiles).values({
      deployment_id: id,
      id: String(index),
      path: file.path,
      size: file.size,
      sha256: file.sha256,
      media_type: file.mediaType,
      object_key: key,
    })
  }
  return inventory
}

/** What each tool's page 3 and page 4 show, by the word in the source. */
const TOOLS = [
  {
    slug: 'peitho',
    dir: 'peitho',
    shown: 'body',
    // peitho keeps the page in the query (?slide=N).
    acs: 'F03-AC4, F03-AC143, F03-AC174',
    three: 'charlie',
    four: 'delta',
  },
  // One HTML file holding every page; the page on show is marked.
  {
    slug: 'marp',
    dir: 'marp',
    shown: '.bespoke-marp-active section',
    // Marp keeps the page in the fragment (#N), the form the service reads first.
    acs: 'F03-AC4, F03-AC143',
    three: 'charlie',
    four: 'delta',
  },
]

/**
 * reveal.js outputs, each as a slide of its own (the variants of
 * scripts/fixtures/tools/revealjs). They differ in how the page initializes
 * reveal.js: its defaults, which do not write the address; `hash: true`,
 * which writes it from 0; `hashOneBasedIndex: true`, which counts from 1.
 */
const SURAIDO = [
  { slug: 'suraido', dir: 'suraido', apart: [] },
  // The same output without the class of its built-in layout (<Pad>): its
  // own elements carry no class of its name, as slides that write plain HTML
  // do not (the bundle's one word of it is changed; nothing else is).
  { slug: 'suraido-plain', dir: 'suraido', apart: [], plain: true },
]

const SLIDEV = [
  // `_redirects` is left out of the upload until the service takes a build
  // with it as it is (#710); it is no part of what is checked here.
  { slug: 'slidev', dir: 'slidev', apart: ['_redirects'] },
]

const REVEAL = [
  { slug: 'revealjs', dist: 'dist', acs: 'F03-AC187, F03-AC188' },
  {
    slug: 'revealjs-hash',
    dist: 'dist-hash',
    acs: 'F03-AC187, F03-AC188, F03-AC189',
  },
  {
    slug: 'revealjs-one-based',
    dist: 'dist-one-based',
    acs: 'F03-AC187, F03-AC188, F03-AC189',
  },
  { slug: 'revealjs-fragments', dist: 'dist-fragments', acs: 'F03-AC190' },
  // Slides one above the other: [1, 3, 1] and [2, 1, 2] slides per column.
  { slug: 'revealjs-vertical', dist: 'dist-vertical', acs: 'F03-AC199' },
  {
    slug: 'revealjs-vertical-edges',
    dist: 'dist-vertical-edges',
    acs: 'F03-AC199',
  },
]

/** The files of a tool's built output, as they are put up. */
async function builtOf(tool: {
  dir?: string
  dist?: string
  apart?: string[]
  plain?: boolean
}) {
  const dir = tool.dist ? `revealjs/${tool.dist}` : `${tool.dir}/dist`
  const built = await readBuilt(join(TOOLS_DIR, dir))
  for (const path of tool.apart ?? []) built.delete(path)
  if (tool.plain) {
    for (const [path, bytes] of built)
      if (path.endsWith('.js'))
        built.set(
          path,
          Buffer.from(bytes.toString().replaceAll('suraido-pad', 'pad-plain')),
        )
  }
  return built
}

let browser: Browser
/** The version each slide was stored as, by slug. */
const deployments = new Map<string, string>()
const inventories = new Map<
  string,
  ReturnType<typeof parseInventoryStructure>
>()
beforeAll(async () => {
  await applyMigrations(db)
  await signIn(env)
  for (const [index, tool] of [
    ...TOOLS,
    ...SURAIDO,
    ...REVEAL,
    ...SLIDEV,
  ].entries()) {
    const built = await builtOf(tool)
    const id = await seedPublic(db, tool.slug, index + 1, tool.slug)
    inventories.set(tool.slug, await store(id, built))
    deployments.set(tool.slug, id)
    // An article with pages 3 and 5 of the slides as images (F03-AC193).
    await keepArticle(db, {
      deckId: tool.slug,
      status: 'published',
      citations: [],
      now: 5,
      body: [
        '# Notes',
        `${TEST_ORIGIN}/@owner/${tool.slug}/3`,
        `${TEST_ORIGIN}/@owner/${tool.slug}/5`,
      ].join('\n\n'),
    })
  }
  // A piece of HTML with no document around it: the service serves it as it
  // was put up, with no page script in it (F03-AC153).
  const piece = await seedPublic(db, 'piece', 90, 'piece')
  inventories.set(
    'piece',
    await store(
      piece,
      new Map([['index.html', Buffer.from('<h1>piece</h1>')]]),
    ),
  )
  await keepArticle(db, {
    deckId: 'piece',
    status: 'published',
    citations: [],
    now: 5,
    body: [
      '# Notes',
      `${TEST_ORIGIN}/@owner/piece/3`,
      `${TEST_ORIGIN}/@owner/piece/5`,
    ].join('\n\n'),
  })
  browser = await openTestBrowser(chromium)
})
afterAll(async () => {
  await browser?.close()
  await platform.dispose()
})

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

const serve = serveWith(env)

async function withPage(
  use: (page: Page) => Promise<void>,
  options?: BrowserContextOptions,
  serving: (route: Route) => Promise<void> = serve,
) {
  const context = await browser.newContext(options)
  try {
    await context.route('**/*', serving)
    await use(await context.newPage())
  } finally {
    await context.close()
  }
}

test.each([...TOOLS, ...SURAIDO, ...REVEAL, ...SLIDEV])(
  'F22-AC6: Given the $slug fixture, When it is read as an upload, Then it is within the limits of one version',
  ({ slug }) => {
    const inventory = inventories.get(slug)!
    expect(inventory.files.length).toBeLessThanOrEqual(
      DEFAULT_UPLOAD_LIMITS.files,
    )
    expect(inventory.totalBytes).toBeLessThanOrEqual(
      DEFAULT_UPLOAD_LIMITS.deploymentBytes,
    )
    for (const file of inventory.files)
      expect(file.size).toBeLessThanOrEqual(DEFAULT_UPLOAD_LIMITS.fileBytes)
  },
)

test.each(TOOLS)(
  '$acs: Given the real output of $slug, When the reader opens /@owner/$slug/3 and turns a page, Then page 3 shows and the address becomes /4',
  async ({ slug, shown, three, four }) => {
    await withPage(async (page) => {
      await page.goto(`${TEST_ORIGIN}/@owner/${slug}/3`)
      const deck = page.frameLocator('iframe#deck')
      await expect
        .poll(() => deck.locator(shown).innerText(), { timeout: 20000 })
        .toContain(three)
      // Reading page 3 has not turned the address on its own.
      expect(new URL(page.url()).pathname).toBe(`/@owner/${slug}/3`)
      // The key is sent as an event in the frame, as peitho's own handler
      // reads it: a key pressed through the browser goes to the page that
      // holds the focus, which is not the frame until a reader clicks it.
      await deck
        .locator('body')
        .dispatchEvent('keydown', { key: 'ArrowRight', bubbles: true })
      await expect
        .poll(() => deck.locator(shown).innerText(), { timeout: 20000 })
        .toContain(four)
      await page.waitForURL((url) => url.pathname === `/@owner/${slug}/4`)
    })
  },
  60000,
)

const WORDS = ['alpha', 'bravo', 'charlie', 'delta', 'echo']

/** Which pages' words are on show in the slides' frame. */
async function wordsShown(deck: FrameLocator) {
  const text = await deck.locator('body').innerText()
  return WORDS.filter((word) => text.includes(word))
}

/** Where the slides' frame is, without its origin. */
const frameAt = (page: Page) => {
  const url = new URL(
    page
      .frames()
      .find((frame) => frame.url().includes('.content.example'))!
      .url(),
  )
  return url.pathname + url.search + url.hash
}

/** Presses a key as the reader does: the frame holds the focus. */
async function pressInDeck(page: Page, key: string) {
  await page.locator('iframe#deck').focus()
  await page
    .frames()
    .find((frame) => frame.url().includes('.content.example'))!
    .evaluate(() => window.focus())
  await page.keyboard.press(key)
}

const addressOf = (page: Page) => new URL(page.url()).pathname

/** The slide on show in reveal.js, by the words in its text. */
const revealShown = (deck: FrameLocator) =>
  deck
    .locator('.reveal .slides section.present')
    .last()
    .innerText()
    // The theme sets capitals.
    .then((text) => text.toLowerCase())

test.each(REVEAL.filter((_, index) => index < 3))(
  '$acs: Given the real output of reveal.js ($slug), When the reader opens /@owner/$slug/3 and turns a page, Then page 3 shows, the address stays at 3, and it becomes /4 after the turn',
  async ({ slug }) => {
    await withPage(async (page) => {
      await page.goto(`${TEST_ORIGIN}/@owner/${slug}/3`)
      const deck = page.frameLocator('iframe#deck')
      await expect
        .poll(() => revealShown(deck), { timeout: 20000 })
        .toContain('charlie')
      // Settle: the slides are not moved on after they show page 3.
      await new Promise((resolve) => setTimeout(resolve, 1000))
      expect(await revealShown(deck)).toContain('charlie')
      expect(addressOf(page)).toBe(`/@owner/${slug}/3`)
      await pressInDeck(page, 'ArrowRight')
      await expect
        .poll(() => revealShown(deck), { timeout: 20000 })
        .toContain('delta')
      await page.waitForURL((url) => url.pathname === `/@owner/${slug}/4`)
      await pressInDeck(page, 'ArrowLeft')
      await page.waitForURL((url) => url.pathname === `/@owner/${slug}/3`)
    })
  },
  60000,
)

test('F03-AC191, F03-AC192: Given the real output of Slidev, When the reader opens /@owner/slidev/3 and turns a page, Then page 3 shows with the address at 3, and going on shows page 4 with the address at /4', async () => {
  await withPage(async (page) => {
    await page.goto(`${TEST_ORIGIN}/@owner/slidev/3`)
    const deck = page.frameLocator('iframe#deck')
    await expect
      .poll(() => wordsShown(deck), { timeout: 20000 })
      .toEqual(['charlie'])
    // Slidev redirects a path of its own after it starts: let it settle.
    await new Promise((resolve) => setTimeout(resolve, 1500))
    expect(await wordsShown(deck)).toEqual(['charlie'])
    expect(addressOf(page)).toBe('/@owner/slidev/3')
    expect(new URL(frameAt(page), 'https://x').pathname).toBe('/3')
    await pressInDeck(page, 'ArrowRight')
    await expect
      .poll(() => wordsShown(deck), { timeout: 20000 })
      .toEqual(['delta'])
    await page.waitForURL((url) => url.pathname === '/@owner/slidev/4')
    await pressInDeck(page, 'ArrowLeft')
    await page.waitForURL((url) => url.pathname === '/@owner/slidev/3')
  })
}, 60000)

test.each(['suraido', 'suraido-plain'])(
  'F03-AC184, F03-AC185, F03-AC186: Given the real output of suraido.js (%s), When the reader opens /@owner/<slug>/3, turns to page 4 and back to page 1, Then page 3 shows with the address at 3, then /4, then no number',
  async (slug) => {
    await withPage(async (page) => {
      await page.goto(`${TEST_ORIGIN}/@owner/${slug}/3`)
      const deck = page.frameLocator('iframe#deck')
      await expect
        .poll(() => wordsShown(deck), { timeout: 20000 })
        .toEqual(['charlie'])
      // Settled: the slides were recognised and moved on to page 3, if they
      // showed another first (the address is not the slides' to change).
      await new Promise((resolve) => setTimeout(resolve, 1500))
      expect(await wordsShown(deck)).toEqual(['charlie'])
      expect(addressOf(page)).toBe(`/@owner/${slug}/3`)
      await pressInDeck(page, 'ArrowRight')
      await expect
        .poll(() => wordsShown(deck), { timeout: 20000 })
        .toEqual(['delta'])
      await page.waitForURL((url) => url.pathname === `/@owner/${slug}/4`)
      for (let back = 0; back < 3; back++) await pressInDeck(page, 'ArrowLeft')
      await expect
        .poll(() => wordsShown(deck), { timeout: 20000 })
        .toEqual(['alpha'])
      await page.waitForURL((url) => url.pathname === `/@owner/${slug}`)
    })
  },
  60000,
)

// The article's images of pages move the slides, as the address does when
// they are opened (F03-AC193). Each is pressed after the other, so the move
// is made in slides that are already running.
test.each([
  ['suraido.js', 'suraido', ['charlie', 'echo', 'charlie']],
  ['reveal.js', 'revealjs', ['charlie', 'echo', 'charlie']],
  ['Slidev', 'slidev', ['charlie', 'echo', 'charlie']],
])(
  'F03-AC193: Given the real output of %s with an article holding images of pages 3 and 5, When the reader presses them in turn, Then the slides move to page 3, 5 and 3 again, and the address follows',
  async (_name, slug, words) => {
    await withPage(async (page) => {
      // The viewer scrolls to the slides smoothly: a click made while it
      // moves can miss, which is not what is checked here.
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.goto(`${TEST_ORIGIN}/@owner/${slug}`)
      const deck = page.frameLocator('iframe#deck')
      await expect
        .poll(() => wordsShown(deck), { timeout: 20000 })
        .toEqual(['alpha'])
      // Let the slides settle where they put their own address.
      await new Promise((resolve) => setTimeout(resolve, 1500))
      for (const [at, pressed] of [3, 5, 3].entries()) {
        // The link's own click, as the page's script sees it: pressing it by
        // its place on the screen can miss while the viewer scrolls.
        await page
          .getByRole('link', { name: `スライドの ${pressed} ページへ移る` })
          .first()
          .evaluate((link) => (link as HTMLElement).click())
        await expect
          .poll(() => wordsShown(deck), { timeout: 20000 })
          .toEqual([words[at]])
        await page.waitForURL(
          (url) => url.pathname === `/@owner/${slug}/${pressed}`,
        )
      }
    })
  },
  60000,
)

// Slides of no tool the service reads (peitho keeps its page in the query, as
// the slides were opened; Marp in the fragment) are moved as before: by the
// address of the top of the version with the page as the fragment.
test.each([
  ['peitho', 'body'],
  ['marp', '.bespoke-marp-active section'],
])(
  'F03-AC193: Given the real output of %s with an article holding images of pages 3 and 5, When the reader presses them in turn, Then the slides move to page 3, 5 and 3 again',
  async (slug, shown) => {
    await withPage(async (page) => {
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.goto(`${TEST_ORIGIN}/@owner/${slug}`)
      const deck = page.frameLocator('iframe#deck')
      await expect
        .poll(() => deck.locator(shown).innerText(), { timeout: 20000 })
        .toContain('alpha')
      await new Promise((resolve) => setTimeout(resolve, 1500))
      for (const [pressed, word] of [
        [3, 'charlie'],
        [5, 'echo'],
        [3, 'charlie'],
      ] as const) {
        await page
          .getByRole('link', { name: `スライドの ${pressed} ページへ移る` })
          .first()
          .evaluate((link) => (link as HTMLElement).click())
        await expect
          .poll(() => deck.locator(shown).innerText(), { timeout: 20000 })
          .toContain(word)
      }
    })
  },
  60000,
)

test('F03-AC193: Given the article’s images of pages 3 and 5 pressed within half a second, When the slides answer both, Then neither is moved again by the address afterwards', async () => {
  await withPage(async (page) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto(`${TEST_ORIGIN}/@owner/revealjs`)
    const deck = page.frameLocator('iframe#deck')
    await expect
      .poll(() => wordsShown(deck), { timeout: 20000 })
      .toEqual(['alpha'])
    await new Promise((resolve) => setTimeout(resolve, 1500))
    await page.evaluate(() => {
      for (const n of [3, 5])
        document
          .querySelector<HTMLElement>(`a[data-article-jump="${n}"]`)!
          .click()
    })
    await expect
      .poll(() => wordsShown(deck), { timeout: 20000 })
      .toEqual(['echo'])
    // Past the wait for an answer: a move by the address would show here.
    await new Promise((resolve) => setTimeout(resolve, 1200))
    expect(new URL(frameAt(page), 'https://x').hash).toBe('')
  })
}, 60000)

test('F03-AC193: the last page image alone can fall back and removing its iframe cancels the move', async () => {
  await withPage(async (page) => {
    await page.goto(TEST_ORIGIN + '/@owner/piece')
    await page
      .frameLocator('#deck')
      .getByRole('heading', { name: 'piece' })
      .waitFor()
    await page.waitForLoadState('networkidle')
    const refs = await page.evaluateHandle(() => {
      const frame = document.querySelector<HTMLIFrameElement>('iframe#deck')!
      const link = document.querySelector<HTMLAnchorElement>(
        'a[data-article-jump="3"]',
      )!
      link.click()
      frame.remove()
      return { frame, before: frame.src }
    })
    await page.waitForTimeout(650)
    expect(
      await refs.evaluate(({ frame, before }) => frame.src === before),
    ).toBe(true)
  })
})

test('F26-AC17: the article image remains an ordinary page link without JavaScript', async () => {
  const context = await browser.newContext({ javaScriptEnabled: false })
  try {
    await context.route('**/*', serve)
    const page = await context.newPage()
    await page.goto(TEST_ORIGIN + '/@owner/piece')
    const link = page.locator('a[data-article-jump="3"]')
    expect(await link.getAttribute('href')).toBe('/@owner/piece/3')
    await link.evaluate((element) =>
      element.scrollIntoView({ behavior: 'instant', block: 'center' }),
    )
    // The browser hands a click to the frame it finds in the last frame it
    // drew. Right after the scroll, that can still be the slides' frame that
    // was under the point before, and the click is lost (#1001). A capture
    // needs a frame drawn after the scroll, and this page runs no script to
    // wait with.
    await page.screenshot({ clip: { x: 0, y: 0, width: 1, height: 1 } })
    await link.click()
    await page.waitForURL(TEST_ORIGIN + '/@owner/piece/3')
  } finally {
    await context.close()
  }
})

test('F03-AC193: Given a piece of HTML the service serves without its page script, When the reader presses the article’s images of pages 3 and 5, Then the slides are moved to /#3 and /#5 as they always were', async () => {
  await withPage(async (page) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto(`${TEST_ORIGIN}/@owner/piece`)
    const deck = page.frameLocator('iframe#deck')
    await expect
      .poll(() => deck.locator('h1').innerText(), { timeout: 20000 })
      .toBe('piece')
    for (const pressed of [3, 5]) {
      await page
        .getByRole('link', { name: `スライドの ${pressed} ページへ移る` })
        .first()
        .evaluate((link) => (link as HTMLElement).click())
      await expect
        .poll(() => new URL(frameAt(page), 'https://x').hash, {
          timeout: 10000,
        })
        .toBe(`#${pressed}`)
    }
  })
}, 60000)

const OPENS_AT_THREE = [
  ['suraido.js', 'suraido'],
  ['reveal.js', 'revealjs'],
  ['Slidev', 'slidev'],
]

async function exchangeText(
  page: Page,
  message:
    | { type: 'slide:text-request'; page?: number }
    | { type: 'slide:translation'; texts: string[] },
) {
  return page
    .locator('iframe#deck')
    .evaluate((frame: HTMLIFrameElement, message) => {
      const target = frame.contentWindow!
      const origin = new URL(frame.src).origin
      const id = 'third-page'
      const reply =
        message.type === 'slide:text-request'
          ? 'slide:text'
          : 'slide:translated'
      return new Promise<unknown>((resolve) => {
        const receive = (event: MessageEvent) => {
          if (
            event.source !== target ||
            event.origin !== origin ||
            event.data?.id !== id ||
            event.data?.type !== reply
          )
            return
          window.removeEventListener('message', receive)
          resolve(event.data)
        }
        window.addEventListener('message', receive)
        target.postMessage({ ...message, id }, origin)
      })
    }, message)
}

test.each([
  ...SURAIDO.map(({ slug }) => [slug, '#root > .deck']),
  ...REVEAL.map(({ slug }) => [slug, '.reveal .slides section.present']),
  ...SLIDEV.map(({ slug }) => [slug, '.slidev-page[data-slidev-no="3"]']),
  ...TOOLS.filter(({ slug }) => slug === 'marp').map(({ slug, shown }) => [
    slug,
    shown,
  ]),
])(
  "F50-AC7 F50-AC8: Given the real output of %s open at page 3, When the viewer asks for the text and hands a translation back, Then only the third page's sentences are asked for and replaced",
  async (slug, shown) => {
    await withPage(async (page) => {
      await page.goto(`${TEST_ORIGIN}/@owner/${slug}/3`)
      const current = page.frameLocator('iframe#deck').locator(shown).last()
      await expect
        .poll(() => current.innerText(), { timeout: 20000 })
        .toMatch(/charlie/i)
      const reply = await exchangeText(page, { type: 'slide:text-request' })
      expect(reply).toMatchObject({ page: 3, texts: expect.any(Array) })
      const { texts } = reply as { texts: string[] }
      const words = texts.join(' ')
      expect(words).toContain('charlie')
      expect(words).not.toMatch(/alpha|bravo|delta|echo/)
      await exchangeText(page, {
        type: 'slide:translation',
        texts: texts.map((text) => 'EN ' + text),
      })
      expect(await current.innerText()).toMatch(/EN [^\n]*charlie/i)
    })
  },
  60000,
)

test('F50-AC8: Given the real output of suraido showing its overview of every slide, When the viewer asks for the text, Then no sentence is sent', async () => {
  await withPage(async (page) => {
    await page.goto(`${TEST_ORIGIN}/@owner/suraido/3`)
    const deck = page.frameLocator('iframe#deck')
    await expect
      .poll(() => deck.locator('.deck').innerText(), { timeout: 20000 })
      .toMatch(/charlie/i)
    // A key pressed while the page settles can be lost (#1304, #1349). One
    // that arrives opens the overview before the press returns: suraido
    // renders it in its key handler. So the key is pressed again only while
    // no overview shows, and a second press never closes it.
    const overviews = () => deck.locator('.overview').count()
    await expect
      .poll(
        async () => {
          if ((await overviews()) === 0) await pressInDeck(page, 'o')
          return overviews()
        },
        { timeout: 20000 },
      )
      .toBeGreaterThan(0)
    expect(
      await exchangeText(page, { type: 'slide:text-request' }),
    ).toMatchObject({ texts: [] })
  })
}, 60000)

test('F50-AC34 F50-AC66: Given peitho still fetching its manifest, When asked for page 3, Then the first reply contains its heading', async () => {
  await withPage(async (page) => {
    let release!: () => void
    const ready = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route('**/manifest.json', async (route) => {
      await ready
      await route.fallback()
    })
    await page.goto(TEST_ORIGIN + '/@owner/peitho/3')
    const canvas = page.frameLocator('iframe#deck').locator('#peitho-canvas')
    await canvas.evaluate((element) => {
      window.addEventListener('message', (event) => {
        if (
          event.data?.type === 'slide:text-request' &&
          event.data.id === 'third-page'
        )
          element.setAttribute('data-requested', '')
      })
    })
    const reply = exchangeText(page, { type: 'slide:text-request' })
    try {
      await expect.poll(() => canvas.getAttribute('data-requested')).toBe('')
      expect(await canvas.locator('section.peitho-slide').count()).toBe(0)
    } finally {
      release()
    }
    expect(await reply).toMatchObject({
      page: 3,
      texts: ['三ページ目 charlie'],
    })
  })
}, 60000)

test('F50-AC66 F50-AC68 F50-AC69: Given real peitho translated on page 3, When turning to page 4 and back, Then each new section stays masked until translated and returns only its own original', async () => {
  await withPage(async (page) => {
    await page.goto(TEST_ORIGIN + '/@owner/peitho/3')
    const deck = page.frameLocator('iframe#deck')
    const heading = deck.locator('#peitho-canvas section.peitho-slide h1')
    for (const [number, text, key] of [
      [3, '三ページ目 charlie', null],
      [4, '四ページ目 delta', 'ArrowRight'],
      [3, '三ページ目 charlie', 'ArrowLeft'],
    ] as const) {
      if (key) {
        await deck
          .locator('body')
          .dispatchEvent('keydown', { key, bubbles: true })
        // A late reply to the previous request must not unmask the new section.
        await page
          .locator('iframe#deck')
          .evaluate((frame: HTMLIFrameElement) => {
            frame.contentWindow!.postMessage(
              { type: 'slide:translation', id: 'third-page', texts: ['Late'] },
              new URL(frame.src).origin,
            )
          })
      }
      expect(await heading.innerText()).toBe(text)
      expect(
        await exchangeText(page, { type: 'slide:text-request' }),
      ).toMatchObject({
        page: number,
        texts: [text],
      })
      if (key) {
        expect(await heading.evaluate((el) => getComputedStyle(el).color)).toBe(
          'rgba(0, 0, 0, 0)',
        )
      }
      await exchangeText(page, {
        type: 'slide:translation',
        texts: ['EN ' + text],
      })
      expect(await heading.innerText()).toBe('EN ' + text)
      expect(
        await deck.locator('style[data-slide-translation-mask]').count(),
      ).toBe(0)
    }
  })
}, 60000)

test('F50-AC65 F50-AC67: Given body text, a table and excluded content in a mounted peitho section, When asked for sentences, Then only the current heading, body and table are returned', async () => {
  await withPage(async (page) => {
    await page.goto(TEST_ORIGIN + '/@owner/peitho/3')
    const section = page
      .frameLocator('iframe#deck')
      .locator('#peitho-canvas section.peitho-slide')
    await section.evaluate((el) => {
      el.removeAttribute('data-empty-slots')
      el.querySelector('.body')!.innerHTML =
        '<p>Body</p><aside class="peitho-footnotes">Notes</aside><table><tr><td>Cell</td></tr></table><svg><foreignObject><div>Diagram</div></foreignObject></svg><img alt="Image">'
      el.querySelector('figure.code')!.textContent = 'Code'
      el.querySelector('.footnotes')!.textContent = 'Footnote'
    })
    expect(
      await exchangeText(page, { type: 'slide:text-request', page: 6 }),
    ).toMatchObject({ page: 6, texts: [] })
    expect(
      await exchangeText(page, { type: 'slide:text-request' }),
    ).toMatchObject({
      page: 3,
      texts: ['三ページ目 charlie', 'Body', 'Cell'],
    })
  })
}, 60000)

test('F50-AC34 F50-AC66: Given a mounted peitho section that no record names, When the viewer asks for the text, Then no sentence is sent and the answer is not held back', async () => {
  await withPage(async (page) => {
    await page.goto(TEST_ORIGIN + '/@owner/peitho/3')
    const section = page
      .frameLocator('iframe#deck')
      .locator('#peitho-canvas section.peitho-slide')
    await section.evaluate((el) => el.setAttribute('data-slide-key', 'other'))
    expect(
      await exchangeText(page, { type: 'slide:text-request' }),
    ).toMatchObject({ page: 3, texts: [] })
  })
}, 60000)

test('F50-AC70 F50-AC71: Given real peitho on page 3, When the pages ahead are asked for, Then the files of those pages answer with the sentences shown there, and a page past the end with none', async () => {
  await withPage(async (page) => {
    await page.goto(TEST_ORIGIN + '/@owner/peitho/3')
    const deck = page.frameLocator('iframe#deck')
    await expect
      .poll(() => deck.locator('#peitho-canvas h1').innerText(), {
        timeout: 20000,
      })
      .toContain('charlie')
    const ahead: Record<number, unknown> = {}
    for (const asked of [4, 5, 6]) {
      ahead[asked] = await exchangeText(page, {
        type: 'slide:text-request',
        page: asked,
      })
    }
    expect(ahead[4]).toMatchObject({ page: 4, texts: ['四ページ目 delta'] })
    expect(ahead[5]).toMatchObject({ page: 5, texts: ['五ページ目 echo'] })
    expect(ahead[6]).toMatchObject({ page: 6, texts: [] })
    // The sentences read ahead are the ones shown when the reader gets there.
    await page.goto(TEST_ORIGIN + '/@owner/peitho/4')
    await expect
      .poll(() => deck.locator('#peitho-canvas h1').innerText(), {
        timeout: 20000,
      })
      .toContain('delta')
    expect(
      await exchangeText(page, { type: 'slide:text-request' }),
    ).toMatchObject({ page: 4, texts: ['四ページ目 delta'] })
  })
}, 60000)

test('F50-AC60 F50-AC61 F50-AC70 F50-AC71: Given real peitho and an English reader, When page 3 is translated and the reader turns to page 4, Then pages 4 and 5 were translated ahead from their own files and turning asks the model for nothing more', async () => {
  // A model stand-in that marks each sentence it is given.
  const run = vi.fn(
    async (
      _model: string,
      input: { messages: { role: string; content: string }[] },
    ) => {
      const { pages } = readModelInput(input.messages)
      const content = modelLines(pages, 'ja', (text) => '<b>EN</b> ' + text)
      return { choices: [{ message: { content } }] }
    },
  )
  const translating = {
    ...env,
    TRANSLATION_LIMITS: {
      uncheckedSentencesAccepted: true,
      monthlyBudgetUnits: 1000,
      authorMonthlyBudgetUnits: 1000,
      unitsPerMillionChars: 100,
      authorWindowSeconds: 3600,
      authorPagesPerWindow: 100,
      maxSentences: 50,
      maxSentenceChars: 200,
      maxTotalChars: 2000,
    },
    AI: { run },
  } as unknown as Env
  const asked = () =>
    run.mock.calls.flatMap(([, input]) =>
      readModelInput(input.messages).pages.flatMap(({ texts }) => texts),
    )
  await withPage(
    async (page) => {
      await page.goto(`${TEST_ORIGIN}/@owner/peitho/3?lang=en`)
      const deck = page.frameLocator('iframe#deck')
      const heading = deck.locator('#peitho-canvas h1')
      await expect
        .poll(() => heading.textContent(), { timeout: 20000 })
        .toBe('<b>EN</b> 三ページ目 charlie')
      await expect
        .poll(() => [...asked()].sort(), { timeout: 20000 })
        .toEqual(['三ページ目 charlie', '五ページ目 echo', '四ページ目 delta'])
      const calls = run.mock.calls.length
      await deck
        .locator('body')
        .dispatchEvent('keydown', { key: 'ArrowRight', bubbles: true })
      await expect
        .poll(() => heading.textContent(), { timeout: 20000 })
        .toBe('<b>EN</b> 四ページ目 delta')
      expect(run).toHaveBeenCalledTimes(calls)
    },
    undefined,
    serveWith(translating),
  )
}, 60000)

test('F50-AC70: Given a peitho page file with hidden elements, When the page ahead is asked for, Then hidden text is left out, as it is when the page shows', async () => {
  const delta = (
    await readFile(
      new URL(
        '../../scripts/fixtures/tools/peitho/dist/slides/003-delta.html',
        import.meta.url,
      ),
      'utf8',
    )
  ).replace(
    '</section>',
    '<p>Shown</p><p hidden>Hidden</p><p style="color: red; display: none">Gone</p></section>',
  )
  await withPage(async (page) => {
    await page.route('**/slides/003-delta.html', (route) =>
      route.fulfill({ contentType: 'text/html', body: delta }),
    )
    await page.goto(TEST_ORIGIN + '/@owner/peitho/3')
    const deck = page.frameLocator('iframe#deck')
    const heading = deck.locator('#peitho-canvas h1')
    await expect
      .poll(() => heading.innerText(), { timeout: 20000 })
      .toContain('charlie')
    expect(
      await exchangeText(page, { type: 'slide:text-request', page: 4 }),
    ).toMatchObject({ page: 4, texts: ['四ページ目 delta', 'Shown'] })
    await page.goto(TEST_ORIGIN + '/@owner/peitho/4')
    await expect
      .poll(() => heading.innerText(), { timeout: 20000 })
      .toContain('delta')
    expect(
      await exchangeText(page, { type: 'slide:text-request' }),
    ).toMatchObject({ page: 4, texts: ['四ページ目 delta', 'Shown'] })
  })
}, 60000)

/** Which pages' words are on show in a frame. */
async function wordsIn(frame: Frame) {
  const text = await frame
    .locator('body')
    .innerText()
    .catch(() => '')
  return WORDS.filter((word) => text.includes(word))
}

test.each(OPENS_AT_THREE)(
  'F03-AC194: Given the real output of %s, When its version is opened as the page itself at /#3, as the capture of the page image does, Then page 3 shows',
  async (_name, slug) => {
    await withPage(async (page) => {
      await page.goto(`https://d-${deployments.get(slug)}.content.example/#3`)
      await expect
        .poll(() => wordsIn(page.mainFrame()), { timeout: 20000 })
        .toEqual(['charlie'])
      await new Promise((resolve) => setTimeout(resolve, 1000))
      expect(await wordsIn(page.mainFrame())).toEqual(['charlie'])
    })
  },
  60000,
)

test.each(OPENS_AT_THREE)(
  'F03-AC198: Given the real output of %s in an embed on another site, When /embed/@owner/<slug>/3 is opened, Then page 3 shows',
  async (_name, slug) => {
    await withPage(async (page) => {
      await page.route('https://blog.example/post', (route) =>
        route.fulfill({
          contentType: 'text/html',
          body: `<!doctype html><title>post</title><iframe src="${TEST_ORIGIN}/embed/@owner/${slug}/3" width="800" height="500"></iframe>`,
        }),
      )
      await page.goto('https://blog.example/post')
      const slides = () =>
        page.frames().find((frame) => frame.url().includes('.content.example'))
      await expect
        .poll(
          async () => {
            const frame = slides()
            return frame ? wordsIn(frame) : []
          },
          { timeout: 20000 },
        )
        .toEqual(['charlie'])
      await new Promise((resolve) => setTimeout(resolve, 1000))
      expect(await wordsIn(slides()!)).toEqual(['charlie'])
    })
  },
  60000,
)

/** The page of each slide of the vertical fixtures, by the word it shows. */
const PAGE_OF_WORD: Record<string, number> = {
  alpha: 1,
  bravo: 2,
  charlie: 3,
  delta: 4,
  echo: 5,
}
const WORD_OF_PAGE = Object.keys(PAGE_OF_WORD)

/** Opens the slides at a page and waits for the slide that should show. */
async function openRevealAt(page: Page, slug: string, at: number) {
  await page.goto(`${TEST_ORIGIN}/@owner/${slug}/${at}`)
  const deck = page.frameLocator('iframe#deck')
  await expect
    .poll(() => revealShown(deck), { timeout: 20000 })
    .toContain(WORD_OF_PAGE[at - 1])
  // Settle: the slides are not moved on after they show the page.
  await new Promise((resolve) => setTimeout(resolve, 800))
  expect(await revealShown(deck)).toContain(WORD_OF_PAGE[at - 1])
  return deck
}

// Page 1 is column 1, pages 2 to 4 are the three slides of column 2 from the
// top, page 5 is column 3 (F03-AC199).
test.each([
  [1, 'alpha'],
  [2, 'bravo'],
  [3, 'charlie'],
  [4, 'delta'],
  [5, 'echo'],
])(
  'F03-AC199: Given the real output of reveal.js with a column of three slides, When the reader opens /@owner/revealjs-vertical/%i, Then the slide of that place in reading order shows (%s) and the address stays',
  async (at, word) => {
    await withPage(async (page) => {
      const deck = await openRevealAt(page, 'revealjs-vertical', at)
      expect(await revealShown(deck)).toContain(word)
      // The first page has no number in the address.
      expect(addressOf(page)).toBe(
        at === 1
          ? '/@owner/revealjs-vertical'
          : `/@owner/revealjs-vertical/${at}`,
      )
    })
  },
  60000,
)

test('F03-AC200: Given the slides opened at the middle of the column, When the reader goes down, Then the address becomes /4', async () => {
  await withPage(async (page) => {
    const deck = await openRevealAt(page, 'revealjs-vertical', 3)
    await pressInDeck(page, 'ArrowDown')
    await expect
      .poll(() => revealShown(deck), { timeout: 20000 })
      .toContain('delta')
    await page.waitForURL(
      (url) => url.pathname === '/@owner/revealjs-vertical/4',
    )
  })
}, 60000)

/** Counts the keys that reach the page and its slides, to say where one went (#1002). */
async function watchKeys(page: Page) {
  const count = () => {
    const w = window as unknown as { __keys?: string[] }
    w.__keys = []
    addEventListener('keydown', (event) => w.__keys!.push(event.key), true)
  }
  await page.evaluate(count).catch(() => {})
  await page
    .frames()
    .find((frame) => frame.url().includes('.content.example'))
    ?.evaluate(count)
    .catch(() => {})
}

/**
 * Adds where a key went and what reveal.js was doing to a failed wait, so a
 * failure that only CI shows says whether the key reached the slides and
 * whether they were ready for it. It only reads: the verdict is the original
 * error (#1002).
 */
async function withDeckState(page: Page, error: unknown) {
  const slides = page
    .frames()
    .find((frame) => frame.url().includes('.content.example'))
  const within = <T>(read: Promise<T> | undefined) =>
    Promise.race([
      read ?? Promise.resolve('no frame'),
      new Promise<string>((resolve) =>
        setTimeout(() => resolve('unreadable in 2s'), 2000),
      ),
    ]).catch((reason) => `error: ${reason}`)
  const detail = JSON.stringify({
    url: page.url(),
    page: await within(
      page.evaluate(() => ({
        keys: (window as unknown as { __keys?: string[] }).__keys,
        focus: document.hasFocus(),
        active: document.activeElement?.localName,
      })),
    ),
    slides: await within(
      slides?.evaluate(() => {
        type Reveal = {
          isReady(): boolean
          getIndices(): unknown
          isOverview(): boolean
          isPaused(): boolean
          getConfig(): { keyboard?: unknown; navigationMode?: string }
        }
        const reveal = (window as unknown as { Reveal?: Reveal }).Reveal
        return {
          keys: (window as unknown as { __keys?: string[] }).__keys,
          focus: document.hasFocus(),
          active: document.activeElement?.localName,
          ready: reveal?.isReady(),
          indices: reveal?.getIndices(),
          overview: reveal?.isOverview(),
          paused: reveal?.isPaused(),
          keyboard: reveal?.getConfig().keyboard,
          mode: reveal?.getConfig().navigationMode,
        }
      }),
    ),
  })
  if (error instanceof Error) error.message += `\ndeck: ${detail}`
  return error
}

test.each([
  ['the top of the column (page 2)', 2],
  ['the bottom of the column (page 4)', 4],
])(
  'F03-AC201: Given the slides opened at %s, When the reader goes right, Then the address becomes /5, past the slides of the column',
  async (_where, at) => {
    await withPage(async (page) => {
      const deck = await openRevealAt(page, 'revealjs-vertical', at)
      await watchKeys(page)
      await pressInDeck(page, 'ArrowRight')
      try {
        await expect
          .poll(() => revealShown(deck), { timeout: 20000 })
          .toContain('echo')
      } catch (error) {
        throw await withDeckState(page, error)
      }
      await page.waitForURL(
        (url) => url.pathname === '/@owner/revealjs-vertical/5',
      )
    })
  },
  60000,
)

test.each([
  [
    'revealjs-vertical',
    [
      'ArrowRight',
      'ArrowDown',
      'ArrowDown',
      'ArrowUp',
      'ArrowRight',
      'ArrowLeft',
      'ArrowLeft',
      'ArrowUp',
    ],
  ],
  [
    'revealjs-vertical-edges',
    [
      'ArrowDown',
      'ArrowRight',
      'ArrowRight',
      'ArrowDown',
      'ArrowUp',
      'ArrowLeft',
      'ArrowLeft',
      'ArrowUp',
    ],
  ],
])(
  'F03-AC199, F03-AC200, F03-AC201: Given the slides %s opened at page 1, When the reader goes right, down, up and left, Then after every key the address names the place of the slide that shows, in reading order',
  async (slug, keys) => {
    await withPage(async (page) => {
      const deck = await openRevealAt(page, slug, 1)
      for (const key of keys) {
        await pressInDeck(page, key)
        await new Promise((resolve) => setTimeout(resolve, 900))
        const shown = await revealShown(deck)
        const word = WORD_OF_PAGE.find((candidate) =>
          shown.includes(candidate),
        )!
        const expected =
          PAGE_OF_WORD[word] === 1
            ? `/@owner/${slug}`
            : `/@owner/${slug}/${PAGE_OF_WORD[word]}`
        expect(addressOf(page), `after ${key}, ${word} shows`).toBe(expected)
      }
    })
  },
  60000,
)

test('F03-AC190: Given the real output of reveal.js whose page 3 shows its lines one at a time, When the reader steps through them, Then the address stays at page 3 until the next page', async () => {
  await withPage(async (page) => {
    // The slides may tell a page again that they have told.
    const told: number[] = []
    await page.exposeFunction('told', (n: number) => {
      if (told.at(-1) !== n) told.push(n)
    })
    await page.addInitScript(() =>
      addEventListener('message', ({ source, data }) => {
        // Pages of theirs are in the article under them, and tell theirs too.
        const slides = document.querySelector<HTMLIFrameElement>('iframe#deck')
        if (data?.type === 'slide:page' && source === slides?.contentWindow)
          (window as unknown as { told: (n: number) => void }).told(data.page)
      }),
    )
    await page.goto(`${TEST_ORIGIN}/@owner/revealjs-fragments/3`)
    const deck = page.frameLocator('iframe#deck')
    await expect
      .poll(() => revealShown(deck), { timeout: 20000 })
      .toContain('charlie')
    for (const step of ['first-step', 'second-step']) {
      await pressInDeck(page, 'ArrowRight')
      await expect
        .poll(() =>
          deck.locator(`.fragment.visible:has-text("${step}")`).count(),
        )
        .toBe(1)
      await new Promise((resolve) => setTimeout(resolve, 500))
      expect(addressOf(page)).toBe('/@owner/revealjs-fragments/3')
    }
    expect(told).toEqual([3])
    await pressInDeck(page, 'ArrowRight')
    await expect
      .poll(() => revealShown(deck), { timeout: 20000 })
      .toContain('delta')
    await page.waitForURL(
      (url) => url.pathname === '/@owner/revealjs-fragments/4',
    )
    expect(told).toEqual([3, 4])
  })
}, 60000)

const RECORD_NOTE =
  'A record of what happens now, not an expectation: the spec has not decided how these slides should behave (#694, open question 2)'

test(`${RECORD_NOTE}. Given Slidev's output as built, When it is read as an upload, Then \`_redirects\` is refused as a file type, and the rest is within the limits of one version (F22-AC6)`, async () => {
  const built = await readBuilt(join(TOOLS_DIR, 'slidev', 'dist'))
  expect([...built.keys()]).toContain('_redirects')
  const inventoryOf = (files: Map<string, Buffer>) =>
    parseInventoryStructure({
      entry: 'index.html',
      files: [...files].map(([path, bytes]) => ({
        path,
        size: bytes.byteLength,
        sha256: 'a'.repeat(64),
      })),
    })
  expect(() => inventoryOf(built)).toThrow('Unsupported static file type')
  built.delete('_redirects')
  const inventory = inventoryOf(built)
  expect(inventory.files.length).toBe(42)
  expect(inventory.files.length).toBeLessThanOrEqual(
    DEFAULT_UPLOAD_LIMITS.files,
  )
  expect(inventory.totalBytes).toBeLessThanOrEqual(
    DEFAULT_UPLOAD_LIMITS.deploymentBytes,
  )
})

test.each([
  ['revealjs', '5'],
  ['marp', '5'],
  ['suraido', '5'],
  ['slidev', null],
  ['peitho', null],
] as const)(
  'F03-AC284: Given real %s slides, when the fifth page is reported, then the viewer total is %s',
  async (slug, total) => {
    await withPage(async (page) => {
      await page.goto(TEST_ORIGIN + '/@owner/' + slug + '/5')
      const deck = page.frameLocator('iframe#deck')
      const visibleWords =
        slug === 'marp'
          ? deck.locator('.bespoke-marp-active section')
          : deck.locator('body')
      await expect
        .poll(() => visibleWords.innerText(), { timeout: 20000 })
        .toContain('echo')
      const viewer = page.locator('.viewer')
      await expect
        .poll(() => viewer.getAttribute('data-current-slide'), {
          timeout: 20000,
        })
        .toBe('/@owner/' + slug + '/5')
      await expect
        .poll(() => viewer.getAttribute('data-slide-total'))
        .toBe(total)
    })
  },
  60000,
)

test('F49-AC20: Given a real reveal.js deck in vertical reading on a phone, When the reader swipes up from the center of the second frame, Then the reading pages scroll down', async () => {
  await withPage(
    async (page) => {
      await page.goto(TEST_ORIGIN + '/@owner/revealjs')
      await pageReady(page)
      await stylesApplied(page)
      await page.getByRole('button', { name: '縦読み' }).tap()
      const pages = page.locator('.reading-pages')
      const second = pages.locator('.reading-frame').nth(1)
      await expect
        .poll(() => revealShown(second.contentFrame()))
        .toContain('bravo')
      const { x, y } = await second.evaluate((frame) => {
        const rect = frame.getBoundingClientRect()
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
      })
      const scrollTop = () => pages.evaluate((el) => el.scrollTop)
      const before = await scrollTop()
      const cdp = await page.context().newCDPSession(page)
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x, y }],
      })
      for (const distance of [30, 60, 90, 120]) {
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x, y: y - distance }],
        })
      }
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchEnd',
        touchPoints: [],
      })
      await expect.poll(scrollTop).toBeGreaterThan(before)
    },
    { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
  )
}, 60000)

test.each(['suraido', 'revealjs', 'marp'])(
  'F49-AC16: Given the real output of %s on a phone, When the reader opens vertical reading, Then it stacks one frame per page in order and each frame shows its own page',
  async (slug) => {
    await withPage(async (page) => {
      await page.setViewportSize({ width: 390, height: 844 })
      await page.goto(TEST_ORIGIN + '/@owner/' + slug)
      await pageReady(page)
      await stylesApplied(page)
      await page.getByRole('button', { name: '縦読み' }).click()
      const frames = page.locator('.reading-pages iframe')
      await expect.poll(() => frames.count()).toBe(WORDS.length)
      for (const [index, word] of WORDS.entries()) {
        const frame = frames.nth(index)
        expect(new URL((await frame.getAttribute('src'))!).hash).toBe(
          '#' + (index + 1),
        )
        await frame.scrollIntoViewIfNeeded()
        expect(
          await frame.evaluate((el: HTMLIFrameElement) => [
            el.offsetWidth,
            el.offsetHeight,
          ]),
        ).toEqual([1280, 720])
        await expect
          .poll(() =>
            frame.evaluate((el) =>
              Math.abs(
                el.getBoundingClientRect().width -
                  el.parentElement!.getBoundingClientRect().width,
              ),
            ),
          )
          .toBeLessThanOrEqual(2)
        const deck = frame.contentFrame()
        if (slug === 'revealjs')
          await expect.poll(() => revealShown(deck)).toContain(word)
        else if (slug === 'marp')
          await expect
            .poll(() =>
              deck.locator('.bespoke-marp-active section').innerText(),
            )
            .toContain(word)
        else await expect.poll(() => wordsShown(deck)).toEqual([word])
      }
    })
  },
  60000,
)

test('F49-AC16: Given the real output of reveal.js on a phone, When the reader opens vertical reading and does not scroll, Then every frame, also those below the screen, shows its own page', async () => {
  await withPage(async (page) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(TEST_ORIGIN + '/@owner/revealjs')
    await pageReady(page)
    await stylesApplied(page)
    await page.getByRole('button', { name: '縦読み' }).click()
    const frames = page.locator('.reading-pages iframe')
    await expect.poll(() => frames.count()).toBe(WORDS.length)
    await expect
      .poll(() =>
        frames.evaluateAll((elements) =>
          elements.some(
            (frame) => frame.getBoundingClientRect().top >= window.innerHeight,
          ),
        ),
      )
      .toBe(true)
    for (const [index, word] of WORDS.entries()) {
      const deck = frames.nth(index).contentFrame()
      await expect.poll(() => revealShown(deck)).toContain(word)
    }
  })
}, 60000)

async function waitForTwoAnimationFrames(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  )
}

test('F49-AC37 F49-AC38 F49-AC39 F49-AC40: Given the real output of peitho, which reports no total, When the reader opens vertical reading on a phone, Then it stacks one frame per page up to the last page and no frame beyond it, and the scroll label is a bare number', async () => {
  await withPage(async (page) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') })
    await page.goto(TEST_ORIGIN + '/@owner/peitho')
    await pageReady(page)
    await stylesApplied(page)
    await page.getByRole('button', { name: '縦読み' }).click()
    const pages = page.locator('.reading-pages')
    const frames = pages.locator('iframe')
    await expect.poll(() => frames.count()).toBe(WORDS.length)
    const probe = page.locator('iframe.reading-probe')
    await probe.waitFor({ state: 'attached' })
    expect(await probe.getAttribute('aria-hidden')).toBe('true')
    expect(await probe.getAttribute('tabindex')).toBe('-1')
    expect(await probe.getAttribute('inert')).not.toBeNull()
    const probeFrame = await (await probe.elementHandle()).contentFrame()
    if (!probeFrame) throw new Error('Missing peitho probe frame')
    await probeFrame.waitForLoadState('load')
    await waitForTwoAnimationFrames(page)
    expect(await frames.count()).toBe(WORDS.length)
    expect(
      await frames.evaluateAll((elements: HTMLIFrameElement[]) =>
        elements.map((frame) => new URL(frame.src).hash),
      ),
    ).toEqual(WORDS.map((_, index) => '#' + (index + 1)))
    await page.clock.pauseAt(new Date('2026-01-01T01:00:00Z'))
    await pages.evaluate((el) => {
      el.scrollTop = el.scrollHeight
    })
    const label = page.locator('.reading-page-number')
    await label.waitFor({ state: 'visible' })
    await expect.poll(() => label.textContent()).toBe(String(WORDS.length))
    expect(
      await page.locator('.reading-screen [style]:not(.reading-pages)').count(),
    ).toBe(0)
  })
}, 60000)

test("F49-AC37 F49-AC38 F49-AC39: Given the real output of Slidev, which a frame script counts pages of, When the reader opens vertical reading on a phone, Then it stacks one frame per page up to the last page and no frame beyond it, and the viewer's own page navigation is unchanged", async () => {
  await withPage(async (page) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') })
    await page.goto(TEST_ORIGIN + '/@owner/slidev')
    await pageReady(page)
    await stylesApplied(page)
    const deck = page.frameLocator('iframe#deck')
    await expect
      .poll(() => wordsShown(deck), { timeout: 20000 })
      .toEqual(['alpha'])
    await page.getByRole('button', { name: '次のページ', exact: true }).click()
    await page.waitForURL((url) => url.pathname === '/@owner/slidev/2')
    expect(
      await page.locator('.viewer').getAttribute('data-slide-total'),
    ).toBeNull()
    await page.getByRole('button', { name: '縦読み' }).click()
    const pages = page.locator('.reading-pages')
    const frames = pages.locator('iframe')
    await expect.poll(() => frames.count()).toBe(WORDS.length)
    const probe = page.locator('iframe.reading-probe')
    if ((await probe.count()) !== 0) {
      const [handle] = await probe.elementHandles()
      const probeFrame = await handle?.contentFrame()
      if (probeFrame) {
        try {
          await probeFrame.waitForURL((url) => url.origin !== 'null', {
            waitUntil: 'load',
          })
        } catch (error) {
          if (!probeFrame.isDetached()) throw error
        }
      }
    }
    await waitForTwoAnimationFrames(page)
    expect(await frames.count()).toBe(WORDS.length)
    expect(
      await frames.evaluateAll((elements: HTMLIFrameElement[]) =>
        elements.map((frame) => new URL(frame.src).hash),
      ),
    ).toEqual(WORDS.map((_, index) => '#' + (index + 1)))
    await page.clock.pauseAt(new Date('2026-01-01T01:00:00Z'))
    await pages.evaluate((el) => {
      el.scrollTop = el.scrollHeight
    })
    const label = page.locator('.reading-page-number')
    await label.waitFor({ state: 'visible' })
    await expect.poll(() => label.textContent()).toBe('5/5')
    await page.clock.runFor(1200)
    expect(await label.textContent()).toBe('')
    expect(
      await page.locator('.viewer').getAttribute('data-slide-total'),
    ).toBeNull()
  })
}, 60000)

test('F49-AC19 F49-AC20 F49-AC21 F49-AC22: Given a five-page suraido deck When the reader scrolls Then the current page stays visible until 1200ms after the last scroll', async () => {
  await withPage(async (page) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') })
    await page.goto(TEST_ORIGIN + '/@owner/suraido')
    await pageReady(page)
    await stylesApplied(page)
    await page.getByRole('button', { name: '縦読み' }).click()
    const area = page.locator('.reading-pages')
    const boxes = area.locator('.reading-page')
    const label = page.locator('.reading-page-number')
    await expect.poll(() => boxes.count()).toBe(5)
    await page.clock.pauseAt(new Date('2026-01-01T01:00:00Z'))
    const scrollToSecond = () =>
      boxes.nth(1).evaluate((box) => {
        const area = box.parentElement!
        area.scrollTop +=
          box.getBoundingClientRect().top - area.getBoundingClientRect().top
      })
    const expectPage = async (value: string) => {
      await expect.poll(() => label.innerText()).toBe(value)
      expect(await label.isVisible()).toBe(true)
    }
    await scrollToSecond()
    await expectPage('2/5')
    await page.clock.runFor(1199)
    await expectPage('2/5')
    await page.clock.runFor(1)
    expect(await label.getAttribute('hidden')).not.toBeNull()

    await area.evaluate((el) => {
      el.scrollTop -= 1
    })
    await expectPage('2/5')
    await page.clock.runFor(1000)
    await area.evaluate((el) => {
      el.scrollTop = 0
    })
    await expectPage('1/5')
    await page.clock.runFor(1199)
    await expectPage('1/5')
    await page.clock.runFor(1)
    expect(await label.getAttribute('hidden')).not.toBeNull()

    await area.evaluate((el) => {
      el.scrollTop = el.scrollHeight
    })
    await expectPage('5/5')
  })
}, 60000)

async function enterFullscreenDeck(page: Page) {
  await page.addInitScript(() => {
    window.addEventListener('message', (event) => {
      if (
        window === window.top &&
        event.source ===
          document.querySelector<HTMLIFrameElement>('iframe#deck')
            ?.contentWindow &&
        event.data?.type === 'slide:page'
      ) {
        document.documentElement.dataset.deckReportedPage = 'true'
      }
      if (
        window !== window.top &&
        event.source === parent &&
        event.data?.type === 'slide:reading'
      ) {
        document.documentElement.dataset.observedReadingMode = event.data.mode
      }
    })
  })
  await page.goto(TEST_ORIGIN + '/@owner/suraido')
  await pageReady(page)
  await stylesApplied(page)
  await expect
    .poll(() => page.locator('html').getAttribute('data-deck-reported-page'))
    .toBe('true')
  const trigger = page.locator('.viewer-vertical-trigger')
  await trigger.click()
  await page.locator('.reading-header .reading-switch').click()
  return trigger
}

test('F49-AC52 F49-AC53 F49-AC54 F49-AC55 F49-AC56 F49-AC57 F49-AC58: Given a fullscreen suraido deck, When the reader uses the menu button, Then they can dismiss the menu, turn pages and switch views', async () => {
  await withPage(
    async (page) => {
      const trigger = await enterFullscreenDeck(page)
      const deck = page.frameLocator('iframe#deck')
      const mode = () =>
        deck.locator('html').getAttribute('data-observed-reading-mode')
      await expect.poll(mode).toBe('fullscreen')
      const screen = page.locator('.fullscreen-screen')
      const button = screen.locator('.fullscreen-menu-button')
      const menu = screen.getByRole('menu')
      const items = menu.getByRole('menuitem')
      const item = (name: string) =>
        menu.getByRole('menuitem', { name, exact: true })
      const turns = screen.locator('.fullscreen-turns')
      const menuState = () => screen.getAttribute('data-menu')
      const paging = () => screen.getAttribute('data-paging')
      const buttonFocused = () =>
        button.evaluate((el) => el === document.activeElement)
      const reading = page.locator('.reading-screen')
      const back = 'ビューアーに戻る'
      const vertical = '縦読み表示に切り替える'
      const show = 'ページングを表示する'

      expect(await screen.locator('.fullscreen-header').count()).toBe(0)
      await button.waitFor()
      const box = await button.boundingBox()
      expect(box).toEqual({ x: 390 - 4 - 44, y: 6, width: 44, height: 44 })
      expect(await button.getAttribute('aria-label')).toBe('メニュー')
      expect(await button.getAttribute('aria-haspopup')).toBe('menu')
      expect(await button.getAttribute('aria-expanded')).toBe('false')
      await expect.poll(menuState).toBe('closed')
      await expect.poll(paging).toBe('hidden')
      expect(await turns.isVisible()).toBe(false)

      await page.touchscreen.tap(195, 422)
      expect(await menuState()).toBe('closed')
      expect(await button.isVisible()).toBe(true)

      await button.tap()
      await expect.poll(menuState).toBe('open')
      await expect.poll(() => button.getAttribute('aria-expanded')).toBe('true')
      await menu.waitFor()
      expect(await items.allTextContents()).toEqual([back, vertical, show])
      for (const entry of await items.all())
        expect((await entry.boundingBox())?.height).toBeGreaterThanOrEqual(44)
      await expect
        .poll(() =>
          items.first().evaluate((el) => el === document.activeElement),
        )
        .toBe(true)
      const menuBox = await menu.boundingBox()
      expect(menuBox!.x + menuBox!.width).toBeLessThanOrEqual(390)

      await page.keyboard.press('Escape')
      await expect.poll(menuState).toBe('closed')
      await expect.poll(buttonFocused).toBe(true)
      await button.tap()
      await screen.locator('.fullscreen-backdrop').waitFor()
      await page.touchscreen.tap(60, 500)
      await expect.poll(menuState).toBe('closed')

      await button.tap()
      await item(show).tap()
      await expect.poll(paging).toBe('shown')
      await expect.poll(menuState).toBe('closed')
      await expect.poll(buttonFocused).toBe(true)
      await turns.waitFor()
      const turnsBox = await turns.boundingBox()
      expect(turnsBox!.x).toBeGreaterThanOrEqual(12)
      expect(844 - turnsBox!.y - turnsBox!.height).toBeGreaterThanOrEqual(12)
      expect(await turns.locator('.fullscreen-turn').count()).toBe(2)
      for (const name of ['前のページ', '次のページ']) {
        const target = await turns
          .getByRole('button', { name, exact: true })
          .boundingBox()
        expect(target?.width).toBeGreaterThanOrEqual(44)
        expect(target?.height).toBeGreaterThanOrEqual(44)
      }
      const [current] = await wordsShown(deck)
      const currentIndex = WORDS.indexOf(current)
      expect(currentIndex).toBeGreaterThanOrEqual(0)
      expect(currentIndex).toBeLessThan(WORDS.length - 1)
      await turns.getByRole('button', { name: '次のページ', exact: true }).tap()
      await expect
        .poll(() => wordsShown(deck))
        .toEqual([WORDS[currentIndex + 1]])
      await button.tap()
      expect(await items.nth(2).innerText()).toBe('ページングを隠す')
      await item('ページングを隠す').tap()
      await expect.poll(paging).toBe('hidden')
      await turns.waitFor({ state: 'hidden' })

      await page.setViewportSize({ width: 844, height: 390 })
      await expect
        .poll(() => button.boundingBox())
        .toEqual({ x: 844 - 4 - 44, y: 6, width: 44, height: 44 })
      await expect.poll(mode).toBe('fullscreen')
      await page.setViewportSize({ width: 390, height: 844 })

      await button.tap()
      await item(show).tap()
      await expect.poll(paging).toBe('shown')
      await button.tap()
      await item(vertical).tap()
      await reading.waitFor()
      await screen.waitFor({ state: 'hidden' })
      await reading.locator('.reading-header .reading-switch').tap()
      await screen.waitFor()
      await expect.poll(paging).toBe('hidden')
      await expect.poll(menuState).toBe('closed')
      await button.tap()
      await item(back).tap()
      await screen.waitFor({ state: 'hidden' })
      await reading.waitFor({ state: 'hidden' })
      await trigger.waitFor()
    },
    { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
  )
}, 60000)
