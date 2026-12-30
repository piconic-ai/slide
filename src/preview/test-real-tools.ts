import { readdir, readFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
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
import { afterAll, beforeAll } from 'vitest'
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

// Slides built by real tools, kept as they came out of the tool
// (scripts/fixtures/tools/<tool>/, with the source and how to rebuild).
// The viewer's page handling is checked on them, not on a hand-written
// imitation of what a tool does (issue 694). The tests are in the
// real-tools*.browser.test.ts files, one for each thing a reader does.
export const TOOLS_DIR = 'scripts/fixtures/tools'

/** Every file of a built tool output, by its path in the upload. */
export async function readBuilt(dir: string): Promise<Map<string, Buffer>> {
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

/** What each tool's page 3 and page 4 show, by the word in the source. */
export const TOOLS = [
  {
    slug: 'peitho',
    dir: 'peitho',
    shown: 'body',
    // peitho keeps the page in the query (?slide=N).
    acs: 'F03-AC4, F03-AC143, F03-AC174',
    three: 'charlie',
    four: 'delta',
    // The query numbers its pages alone, so no total is told.
    total: null,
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
    total: '5',
  },
]

export const SURAIDO = [
  { slug: 'suraido', dir: 'suraido', apart: [] },
  // The same output without the class of its built-in layout (<Pad>): its
  // own elements carry no class of its name, as slides that write plain HTML
  // do not (the bundle's one word of it is changed; nothing else is).
  { slug: 'suraido-plain', dir: 'suraido', apart: [], plain: true },
]

export const SLIDEV = [
  // `_redirects` is left out of the upload until the service takes a build
  // with it as it is (issue 710); it is no part of what is checked here.
  { slug: 'slidev', dir: 'slidev', apart: ['_redirects'] },
]

/**
 * reveal.js outputs, each as a slide of its own (the variants of
 * scripts/fixtures/tools/revealjs). They differ in how the page initializes
 * reveal.js: its defaults, which do not write the address; `hash: true`,
 * which writes it from 0; `hashOneBasedIndex: true`, which counts from 1.
 */
export const REVEAL = [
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

export const ALL_TOOLS = [...TOOLS, ...SURAIDO, ...REVEAL, ...SLIDEV]

/** The files of a tool's built output, as they are put up. */
export async function builtOf(tool: {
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

/** Presses a key as the reader does: the frame holds the focus. */
export async function pressInDeck(page: Page, key: string) {
  await page.locator('iframe#deck').focus()
  await page
    .frames()
    .find((frame) => frame.url().includes('.content.example'))!
    .evaluate(() => window.focus())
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

/** The tools whose page the service reads in their own way. */
export const OPENS_AT_THREE = [
  ['suraido.js', 'suraido'],
  ['reveal.js', 'revealjs'],
  ['Slidev', 'slidev'],
]
