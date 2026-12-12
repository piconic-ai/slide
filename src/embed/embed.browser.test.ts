import { addExternalTalk } from '../communities/external-talk-store'
import { externalDocumentPath } from '../communities/external-document'
import { seedCommunity } from '../communities/test-communities'
import { openTestBrowser } from '../test-open-browser'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, expect, test } from 'vitest'
import {
  chromium,
  firefox,
  webkit,
  type Browser,
  type BrowserContext,
  type Page,
  type Request as PlaywrightRequest,
  type Route,
} from 'playwright'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import type { DeckSlug } from '../decks/deck-id'
import { uploadFiles } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import type { Handle } from '../share/handle'
import { EMBED_LINE_HEIGHT, embedCode, embedPath } from './code'

const engineName = process.env.BROWSER ?? 'chromium'
const engine = { chromium, webkit, firefox }[engineName]
if (!engine) throw new Error(`Unknown BROWSER: ${engineName}`)

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env

/** Another site, where an author pastes the code into an article. */
const BLOG = 'https://blog.example'
const TITLE = 'Talk "one" <two> & more'

/**
 * Slides that turn pages, and try what a hostile deck would try on the page
 * around an embed. Whether an attempt went through is judged from outside:
 * requests, pages, downloads, and where the frames are.
 */
const DECK: Record<string, [string, string]> = {
  'index.html': [
    'text/html; charset=utf-8',
    `<!doctype html><title>Deck</title>
    <h1 id="page"></h1>
    <button id="next">next</button>
    <a id="other" href="${TEST_ORIGIN}/@owner/other">other slides</a>
    <a id="outside" href="https://elsewhere.example/page">another site</a>
    <a id="inside" href="/more/">more of these slides</a>
    <form id="form" action="/submit" method="post"><button>send</button></form>
    <script src="/deck.js"></script>`,
  ],
  'deck.js': [
    'text/javascript',
    `const page = () => Number(location.hash.slice(1) || 1)
    const show = () => (document.querySelector('#page').textContent = page())
    addEventListener('hashchange', show)
    show()
    const next = () => (location.hash = '#' + (page() + 1))
    document.querySelector('#next').addEventListener('click', next)
    addEventListener('keydown', (event) => event.key === 'ArrowRight' && next())
    const attempt = (stage) => {
      try { top.location.href = 'https://elsewhere.example/top-' + stage } catch {}
      try { parent.location.href = 'https://elsewhere.example/parent-' + stage } catch {}
      try { window.open('https://elsewhere.example/popup-' + stage) } catch {}
      try {
        const link = document.createElement('a')
        link.href = '/deck.js'
        link.download = 'deck.js'
        document.body.append(link)
        link.click()
      } catch {}
      try { document.querySelector('#form').requestSubmit() } catch {}
      document.body.dataset.attempted = stage
    }
    // Once on its own, and again with the reader's click behind it.
    addEventListener('load', () => attempt('load'))
    document.querySelector('#page').addEventListener('click', () => attempt('click'))`,
  ],
  'more/index.html': ['text/html', '<p id="more">more</p>'],
}

let browser: Browser
let ownerCookie = ''

beforeAll(async () => {
  await applyMigrations(db)
  ownerCookie = await signIn(env)
  await seedCommunity(db, {
    id: 1,
    handle: 'meetup',
    links: ['https://events.example/'],
  })
  for (const url of [
    TEST_ORIGIN + '/@owner/talk/2',
    'https://resources.example/handout',
  ]) {
    const saved = await addExternalTalk(db, {
      communityId: 1,
      addedBy: '722500',
      now: 1,
      meetingUrl: 'https://events.example/annual',
      url,
      title: 'Annual meeting',
      presenter: '',
      playerUrl: null,
    })
    expect(saved.kind).toBe('added')
  }
  const id = await seedPublic(db, 'talk', 1, TITLE)
  const orm = drizzle(db)
  for (const [index, [path, [type, body]]] of Object.entries(DECK).entries()) {
    const key = `${id}/${index}/lease`
    await platform.env.UPLOADS.put(key, body)
    const digest = Buffer.from(
      await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body)),
    ).toString('hex')
    await orm.insert(uploadFiles).values({
      deployment_id: id,
      id: String(index),
      path,
      size: body.length,
      sha256: digest,
      media_type: type,
      object_key: key,
    })
  }
  browser = await openTestBrowser(engine)
}, 60000)
afterAll(async () => {
  await browser?.close()
  await platform.dispose()
}, 60000)

/** The article: the pasted code, and the viewer itself framed the same way. */
const article = (code: string) =>
  `<!doctype html><title>Post</title><h1>Article</h1>
  <div id="pasted" style="width: 640px">${code}</div>
  <iframe id="viewer" src="${TEST_ORIGIN}/@owner/talk" width="640" height="360"></iframe>
  <script>
    window.heard = []
    addEventListener('message', (event) => window.heard.push(event.origin))
  </script>`

type Observed = {
  requests: string[]
  downloads: string[]
  /** Requests to the service from inside the article, with their cookie. */
  service: { path: string; cookie: string | null; status: number }[]
}

/**
 * The headers the Worker would receive. Chromium adds Sec-Fetch-Dest after
 * interception, so a frame's navigation is given the value it sends on the
 * network.
 */
async function forwardedHeaders(request: PlaywrightRequest) {
  const headers = await request.allHeaders()
  if (
    request.method() === 'GET' &&
    new URL(request.url()).pathname.startsWith('/components/')
  )
    delete headers.origin
  return 'sec-fetch-dest' in headers ||
    !request.isNavigationRequest() ||
    !request.frame().parentFrame()
    ? headers
    : { ...headers, 'sec-fetch-dest': 'iframe' }
}

/** Answers the article's site itself and the service's hosts with the Worker. */
function serve(observed: Observed, code: string) {
  return async (route: Route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin === BLOG)
      return route.fulfill({ contentType: 'text/html', body: article(code) })
    const served =
      url.hostname === 'slide.example' ||
      url.hostname.endsWith('.content.example')
    if (!served) return route.abort()
    const headers = await forwardedHeaders(request)
    const response = await server.fetch(
      new Request(url, {
        method: request.method(),
        headers,
        redirect: 'manual',
      }),
      env,
    )
    if (url.hostname === 'slide.example')
      observed.service.push({
        path: url.pathname,
        cookie: headers.cookie ?? null,
        status: response.status,
      })
    await route.fulfill({
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: Buffer.from(await response.arrayBuffer()),
    })
  }
}

/** Opens the article with the code pasted, as a reader signed in on the service. */
async function withArticle(
  code: string,
  use: (
    page: Page,
    observed: Observed,
    context: BrowserContext,
  ) => Promise<void>,
  javaScriptEnabled = true,
) {
  const context = await browser.newContext({
    locale: 'ja-JP',
    javaScriptEnabled,
  })
  try {
    await context.addCookies([
      {
        name: '__Host-slide_owner',
        value: ownerCookie.split('=')[1] ?? '',
        url: TEST_ORIGIN,
        secure: true,
        httpOnly: true,
        sameSite: 'Lax',
      },
    ])
    const observed: Observed = { requests: [], downloads: [], service: [] }
    context.on('request', (request) => observed.requests.push(request.url()))
    context.on('page', (page) =>
      page.on('download', (download) =>
        observed.downloads.push(download.suggestedFilename()),
      ),
    )
    await context.route('**/*', serve(observed, code))
    const page = await context.newPage()
    await page.goto(`${BLOG}/post`)
    await use(page, observed, context)
  } finally {
    await context.close()
  }
}

const code = (page?: number) =>
  embedCode({
    src: `${TEST_ORIGIN}${embedPath('owner' as Handle, 'talk' as DeckSlug, page)}`,
    title: TITLE,
  })
const deckIn = (page: Page) =>
  page.frameLocator('#pasted iframe').frameLocator('#deck')

test('F25-AC1, F25-AC8: Given slides embedded in another origin, When a reader opens them, Then one named 16:9 frame supports turning pages by click and key and following a link to another slide file', async () => {
  await withArticle(code(), async (page, observed) => {
    const deck = deckIn(page)
    await expect.poll(() => deck.locator('#page').textContent()).toBe('1')
    // The pasted code is one frame in its box; the title's quotes and markup made nothing else.
    const pasted = await page.locator('#pasted').evaluate((box) => ({
      children: [...box.querySelectorAll('*')].map((child) => child.tagName),
      title: box.querySelector('iframe')?.title,
      width: box.querySelector('iframe')?.getBoundingClientRect().width,
      height: box.querySelector('iframe')?.getBoundingClientRect().height,
    }))
    expect(pasted.children).toEqual(['DIV', 'IFRAME'])
    expect(pasted.title).toBe(TITLE)
    // 16:9 slides, and the line under them.
    expect([pasted.width, pasted.height]).toEqual([
      640,
      360 + EMBED_LINE_HEIGHT,
    ])

    await deck.locator('#next').click()
    await expect.poll(() => deck.locator('#page').textContent()).toBe('2')
    await page.keyboard.press('ArrowRight')
    await expect.poll(() => deck.locator('#page').textContent()).toBe('3')

    // Under the slides: the title, the author, and the way to the viewer.
    const line = page.frameLocator('#pasted iframe').locator('.embed-line')
    expect(await line.locator('.embed-title').textContent()).toBe(TITLE)
    const open = line.getByRole('link', { name: 'slide.community で開く' })
    expect(await open.getAttribute('href')).toBe(`${TEST_ORIGIN}/@owner/talk`)
    // The service was asked for the page to frame without the reader's session.
    const asked = observed.service.filter(({ path }) =>
      path.startsWith('/embed'),
    )
    expect(asked).toEqual([
      { path: '/embed/@owner/talk', cookie: null, status: 200 },
      { path: '/embed.js', cookie: null, status: 200 },
    ])
    await deck.locator('#inside').click()
    await expect.poll(() => deck.locator('#more').textContent()).toBe('more')
    await page.waitForTimeout(2500)
    expect(await deck.locator('#more').count()).toBe(1)
  })
}, 30000)

test('F25-AC8: Given the code pasted into columns of phone and desktop widths, When a reader opens the page, Then the slides fill the width at 16:9 with the whole line under them', async () => {
  await withArticle(code(), async (page) => {
    const embed = page.frameLocator('#pasted iframe')
    // A theme that centers what it holds in a flex row must not shrink the box.
    for (const [width, display] of [
      [390, 'block'],
      [640, 'block'],
      [1280, 'block'],
      [640, 'flex'],
    ] as const) {
      await page.setViewportSize({ width: width + 100, height: 1200 })
      await page.locator('#pasted').evaluate(
        (box, [w, d]) => {
          box.style.width = `${w}px`
          box.style.display = d
          box.style.justifyContent = 'center'
        },
        [width, display] as const,
      )
      const bounds = async () => {
        const [frame, slides, line] = await Promise.all([
          page.locator('#pasted iframe').boundingBox(),
          embed.locator('#deck').boundingBox(),
          embed.locator('.embed-line').boundingBox(),
        ])
        return { frame, slides, line }
      }
      await expect.poll(async () => (await bounds()).slides?.width).toBe(width)
      const { frame, slides, line } = await bounds()
      if (!frame || !slides || !line) throw new Error('nothing to measure')
      expect(frame.width).toBe(width)
      // No side bars: the slides are as wide as the frame, at their ratio.
      expect(Math.abs(slides.height - (width * 9) / 16)).toBeLessThan(1)
      expect(slides.x).toBe(frame.x)
      // The line sits under the slides and is not cut off.
      expect(Math.abs(line.y - (slides.y + slides.height))).toBeLessThan(1.5)
      expect(line.y + line.height).toBeLessThanOrEqual(
        frame.y + frame.height + 0.5,
      )
      expect(
        Math.abs(frame.y + frame.height - (line.y + line.height)),
      ).toBeLessThan(1)
      // The link to the viewer shows whole inside the frame.
      const open = await embed
        .getByRole('link', { name: 'slide.community で開く' })
        .boundingBox()
      expect(open?.height).toBeGreaterThanOrEqual(44)
      expect(open && open.y + open.height).toBeLessThanOrEqual(
        frame.y + frame.height + 0.5,
      )
      expect(open && open.x + open.width).toBeLessThanOrEqual(
        frame.x + frame.width + 0.5,
      )
    }
  })
}, 30000)

test('F25-AC10: Given the code for /embed/@handle/slug/3 pasted into another origin’s page, When a reader opens that page, Then the slides start on page 3', async () => {
  await withArticle(code(3), async (page) => {
    await expect
      .poll(() => deckIn(page).locator('#page').textContent())
      .toBe('3')
  })
}, 30000)

test('F25-AC2: Given the viewer’s own URL framed in the same page of another origin, When a reader opens that page, Then the viewer does not show there, and only the embed runs the slides', async () => {
  await withArticle(code(), async (page, observed) => {
    await expect
      .poll(() => deckIn(page).locator('#page').textContent())
      .toBe('1')
    // The service answered the framed share URL; the browser refused to show it.
    await expect
      .poll(() => observed.service.map(({ path }) => path))
      .toContain('/@owner/talk')
    await page.waitForTimeout(500)
    const framed = page.frames().map((frame) => frame.url())
    expect(
      framed.filter((url) => url.includes('.content.example')),
    ).toHaveLength(1)
    expect(
      framed.filter((url) => url.startsWith(`${TEST_ORIGIN}/embed/`)),
    ).toEqual([`${TEST_ORIGIN}/embed/@owner/talk`])
    // Chromium and Firefox put their own error page in the refused frame;
    // WebKit keeps the address on an empty document. Either way, nothing
    // the service answered is in it.
    for (const frame of page.frames()) {
      if (!frame.url().startsWith(`${TEST_ORIGIN}/@`)) continue
      const shown = await frame.content()
      expect(shown).not.toContain('<script')
      expect(shown).not.toContain('<iframe')
    }
    // Nothing of the service reached the page around it.
    expect(
      await page.evaluate(
        () => (window as unknown as { heard: string[] }).heard,
      ),
    ).toEqual([])
  })
}, 30000)

test('F25-AC4: Given slides that try to move the page around the embed, open a tab, download and send a form, When a reader opens the page and then clicks in the slides, Then none of it goes through', async () => {
  await withArticle(code(), async (page, observed, context) => {
    const deck = deckIn(page)
    const attempted = () => deck.locator('body').getAttribute('data-attempted')
    await expect.poll(attempted).toBe('load')
    await deck.locator('#page').click()
    await expect.poll(attempted).toBe('click')
    // A navigation, popup, download or submit set off by then shows up.
    await page.waitForTimeout(1000)
    expect(page.url()).toBe(`${BLOG}/post`)
    expect(context.pages()).toHaveLength(1)
    expect(observed.downloads).toEqual([])
    expect(
      observed.requests.filter((url) => /elsewhere|\/submit/.test(url)),
    ).toEqual([])
    expect(page.frames().map((frame) => frame.url())).toContain(
      `${TEST_ORIGIN}/embed/@owner/talk`,
    )
    // The slides are still there, and still turn.
    await deck.locator('#next').click()
    await expect.poll(() => deck.locator('#page').textContent()).toBe('2')
  })
}, 30000)

test.each([
  ['the share URL of other slides', '#other'],
  ['another site', '#outside'],
])(
  'F25-AC4: Given embedded slides on page 2 with a link to %s, When the reader presses it, Then nothing leaves the frame, and the slides are still there to read: untouched, or loaded again from their first page where the browser had replaced them',
  async (_, link) => {
    await withArticle(code(), async (page, observed, context) => {
      const deck = deckIn(page)
      await expect.poll(() => deck.locator('#page').textContent()).toBe('1')
      await deck.locator('#next').click()
      await expect.poll(() => deck.locator('#page').textContent()).toBe('2')
      const asked = observed.requests.length

      await deck.locator(link).click()

      // Chromium puts its error page in the frame, and the embed loads the
      // slides again. Firefox leaves the slides where they were. WebKit
      // leaves them too, but reports a load of the frame as Chromium does,
      // so there the slides are loaded again as well.
      const kept = engineName === 'firefox' ? '2' : '1'
      await page.waitForTimeout(1000)
      await expect
        .poll(() => deck.locator('#page').textContent(), { timeout: 10000 })
        .toBe(kept)
      await deck.locator('#next').click()
      await expect
        .poll(() => deck.locator('#page').textContent())
        .toBe(String(Number(kept) + 1))
      // The move was refused before anything was asked of the service or
      // of the other site, and the article stayed.
      const later = observed.requests.slice(asked)
      expect(
        later.filter((url) => /elsewhere|\/@owner\/other/.test(url)),
      ).toEqual([])
      expect(page.url()).toBe(`${BLOG}/post`)
      expect(context.pages()).toHaveLength(1)
    })
  },
  30000,
)

const compactCode = (size: [number, number], page?: number) =>
  `<iframe src="${TEST_ORIGIN}${embedPath('owner' as Handle, 'talk' as DeckSlug, page)}?t=compact" title="Talk" width="${size[0]}" height="${size[1]}" style="border:0"></iframe>`

test.each([[[640, 360]], [[390, 700]], [[1000, 300]]] as const)(
  'F25-AC12: Given a frame of %j with the compact shape, When a reader opens it, Then the slides fill the whole frame with no line under them, and still turn',
  async (size) => {
    await withArticle(compactCode([size[0], size[1]]), async (page) => {
      const embed = page.frameLocator('#pasted iframe')
      await expect
        .poll(() => deckIn(page).locator('#page').textContent())
        .toBe('1')
      const [frame, slides] = await Promise.all([
        page.locator('#pasted iframe').boundingBox(),
        embed.locator('#deck').boundingBox(),
      ])
      if (!frame || !slides) throw new Error('nothing to measure')
      // Whole frame, to the sub-pixel rounding of the engine.
      expect(slides.x).toBeCloseTo(frame.x, 0)
      expect(slides.y).toBeCloseTo(frame.y, 0)
      expect(slides.width).toBeCloseTo(size[0], 0)
      expect(slides.height).toBeCloseTo(size[1], 0)
      expect(await embed.locator('.embed-line').count()).toBe(0)
      await deckIn(page).locator('#next').click()
      await expect
        .poll(() => deckIn(page).locator('#page').textContent())
        .toBe('2')
    })
  },
  30000,
)

test('F25-AC12, F25-AC10: Given the compact shape at /3, When a reader opens it, Then the slides start on page 3', async () => {
  await withArticle(compactCode([640, 360], 3), async (page) => {
    await expect
      .poll(() => deckIn(page).locator('#page').textContent())
      .toBe('3')
  })
}, 30000)

test('F25-AC4: Given slides that try to move the page around the compact shape, When a reader opens and clicks in the slides, Then none of it goes through', async () => {
  await withArticle(
    compactCode([640, 360]),
    async (page, observed, context) => {
      const deck = deckIn(page)
      const attempted = () =>
        deck.locator('body').getAttribute('data-attempted')
      await expect.poll(attempted).toBe('load')
      await deck.locator('#page').click()
      await expect.poll(attempted).toBe('click')
      await page.waitForTimeout(1000)
      expect(page.url()).toBe(`${BLOG}/post`)
      expect(context.pages()).toHaveLength(1)
      expect(observed.downloads).toEqual([])
      expect(
        observed.requests.filter((url) => /elsewhere|\/submit/.test(url)),
      ).toEqual([])
    },
  )
}, 30000)

for (const width of [390, 1280]) {
  test(`F46-AC44: a hosted page renders its slides at ${width}px`, async () => {
    await withArticle('', async (page) => {
      await page.setViewportSize({ width, height: 800 })
      await page.goto(
        TEST_ORIGIN + externalDocumentPath(TEST_ORIGIN + '/@owner/talk/2'),
      )
      const deck = page.frameLocator('.stage > iframe').frameLocator('iframe')
      await expect
        .poll(() => deck.locator('#page').textContent({ timeout: 1000 }))
        .toBe('2')
      await deck.getByRole('button', { name: 'next' }).click()
      await expect.poll(() => deck.locator('#page').textContent()).toBe('3')
    })
  })
  test(`F46-AC44: an unavailable player offers one source action at ${width}px`, async () => {
    await withArticle('', async (page) => {
      await page.setViewportSize({ width, height: 800 })
      const source = 'https://resources.example/handout'
      await page.goto(TEST_ORIGIN + externalDocumentPath(source))
      expect(await page.locator('a[href="' + source + '"]').count()).toBe(1)
      const panel = page.locator('.stage')
      expect(await panel.innerText()).toContain(
        'この資料は配信元でご覧ください。',
      )
      const stage = await panel.boundingBox()
      const action = await panel.getByRole('link').boundingBox()
      expect(stage!.height).toBeGreaterThan(150)
      expect(action!.width).toBeLessThan(stage!.width / 2)
    })
  })
}

test('F46-AC48: the post frame sizes itself and its original link survives a blocked widget', async () => {
  const source = TEST_ORIGIN + '/@owner/talk/2'
  const post = 'https://x.com/jack/status/20'
  const result = await addExternalTalk(db, {
    communityId: 1,
    addedBy: '722500',
    now: 9,
    meetingUrl: 'https://events.example/web-history',
    url: source,
    title: 'Web と短文投稿の歴史',
    presenter: 'デモ発表者',
    presenterPostUrl: post,
    playerUrl: null,
  })
  expect(result.kind).toBe('added')
  for (const url of [post, 'https://x.com/reader/status/21']) {
    const saved = await server.fetch(
      new Request(TEST_ORIGIN + '/my/slides/talk/links', {
        method: 'POST',
        headers: { Cookie: ownerCookie, Origin: TEST_ORIGIN },
        body: new URLSearchParams({ kind: 'other', url, title: 'Post' }),
      }),
      env,
    )
    expect(saved.status).toBe(303)
  }
  await withArticle('', async (page) => {
    // A fast widget can finish before the viewer's deferred script.
    await page.route('**/share.js', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 700))
      await route.fallback()
    })
    await page.route(
      'https://platform.twitter.com/embed/Tweet.html?*',
      (route) =>
        route.fulfill({
          contentType: 'text/html',
          body: `<p>Post fixture</p><script>
      parent.postMessage({'twttr.embed':{method:'twttr.private.resize',params:[{height:${new URL(route.request().url()).searchParams.get('id') === '20' ? 224 : 340}}]}},'*')
      </script>`,
        }),
    )
    const frame = page.locator('iframe[data-viewer-post="20"]')
    const original = page.locator('.related-links a[href="' + post + '"]')
    for (const path of [externalDocumentPath(source), '/@owner/talk']) {
      await page.goto(TEST_ORIGIN + path)
      await frame.scrollIntoViewIfNeeded()
      await expect.poll(() => frame.getAttribute('height')).toBe('224')
      expect(await original.isVisible()).toBe(false)
      if (path === '/@owner/talk') {
        const other = page.locator('iframe[data-viewer-post="21"]')
        await other.scrollIntoViewIfNeeded()
        await expect.poll(() => other.getAttribute('height')).toBe('340')
        expect(await frame.getAttribute('height')).toBe('224')
      }
    }
    await page.route(
      'https://platform.twitter.com/embed/Tweet.html?*',
      (route) => route.abort(),
    )
    for (const path of [externalDocumentPath(source), '/@owner/talk']) {
      await page.goto(TEST_ORIGIN + path)
      expect(await original.isVisible()).toBe(true)
      expect(await frame.getAttribute('height')).toBe('1')
    }
  })
  await withArticle(
    '',
    async (page, seen) => {
      for (const path of [externalDocumentPath(source), '/@owner/talk']) {
        await page.goto(TEST_ORIGIN + path)
        const frame = page.locator('iframe[data-viewer-post="20"]')
        expect(await frame.getAttribute('src')).toBeNull()
        expect(
          await page
            .locator('.related-links a[href="' + post + '"]')
            .isVisible(),
        ).toBe(true)
      }
      expect(
        seen.requests.some((url) =>
          url.startsWith('https://platform.twitter.com/'),
        ),
      ).toBe(false)
    },
    false,
  )
})
