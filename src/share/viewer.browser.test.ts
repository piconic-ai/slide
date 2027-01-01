import { openTestBrowser } from '../test-open-browser'
import {
  expectMark,
  testViewerStream,
  translationMark,
} from './test-viewer-stream'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, expect, test, vi, type Mock } from 'vitest'
import type { ChatMessage } from '../translations/prompt'
import { modelLines, readModelInput } from '../translations/test-model'
import {
  chromium,
  devices,
  firefox,
  webkit,
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  type Frame,
  type Locator,
  type Page,
  type Request as PlaywrightRequest,
  type Route,
} from 'playwright'
import { scrolledTo, slidesHear } from '../test-page-ready'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { accounts, citations, mutes, uploadFiles } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { addLink } from '../links/store'
import {
  INVITED_ID,
  OWNER_ID,
  seedDeck,
  seedDeployment,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'

/**
 * The browser engine, chosen with BROWSER (chromium, webkit or firefox). CI
 * installs Chromium only; the other engines are run locally.
 */
const engineName = process.env.BROWSER ?? 'chromium'
const engine = { chromium, webkit, firefox }[engineName]
if (!engine) throw new Error(`Unknown BROWSER: ${engineName}`)

/**
 * How each engine words a service worker registration that CSP refused.
 * Without `worker-src 'none'`, WebKit registers it and Firefox fails later
 * during installation, so these messages show the CSP refused it.
 */
const CSP_WORKER_REFUSAL: Record<string, RegExp> = {
  chromium: /Content Security Policy/,
  firefox: /not allowed by policy/,
  webkit: /The operation is insecure/,
}

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const orm = drizzle(db)
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env

/** Author files of the deck, as a static site generator would emit them. */
const DECK: Record<string, [string, string]> = {
  'index.html': [
    'text/html; charset=utf-8',
    `<!doctype html><html><head>
    <link rel="stylesheet" href="/css/site.css">
    <script type="module" src="./js/main.js"></script>
    <script src="/js/probe.js"></script>
    </head><body>
    <h1 id="title">Deck</h1>
    <img id="relative" src="img/dot.svg"><img id="root" src="/img/dot.svg">
    <p id="module"></p><p id="probes"></p>
    <a id="next" href="/next/">next</a>
    <a id="cite" href="${TEST_ORIGIN}/@owner/talk/3">cite</a>
    <a id="elsewhere" href="https://elsewhere.example/landing">elsewhere</a>
    <a id="profile" href="${TEST_ORIGIN}/@owner">profile</a>
    <a id="manage" href="${TEST_ORIGIN}/my/slides">manage</a>
    <form id="form" action="/submit" method="post"><button>send</button></form>
    </body></html>`,
  ],
  'css/site.css': ['text/css', 'h1 { color: rgb(1, 2, 3); }'],
  'img/dot.svg': [
    'image/svg+xml',
    '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>',
  ],
  'js/util.js': ['text/javascript', 'export const answer = "module ok"'],
  'js/main.js': [
    'text/javascript',
    `import { answer } from './util.js'
    document.querySelector('#module').textContent = answer`,
  ],
  // Tries what a hostile deck would try. Whether each attempt went through
  // is judged from outside: requests, pages, and the error it got.
  'js/probe.js': [
    'text/javascript',
    `document.addEventListener('click', () => {
      // A navigation after the reader's click has user activation.
      try { top.location.href = 'https://elsewhere.example/activated' } catch {}
    })
    addEventListener('load', async () => {
      const results = {}
      if (window !== top) {
        try { top.location.href = 'https://elsewhere.example/top' } catch {}
      }
      try { window.open('https://elsewhere.example/popup') } catch {}
      // The page around the deck belongs to another origin.
      try {
        results.parent = window === top ? 'top' : 'read:' + top.document.title
      } catch { results.parent = 'refused' }
      // The reader's session on the service is not this origin's to see.
      results.cookie = document.cookie
      // At the top level a refused download replaces the page with the
      // browser's error page, so it is tried only inside the viewer.
      if (window !== top) try {
        const link = document.createElement('a')
        link.href = '/img/dot.svg'
        link.download = 'dot.svg'
        document.body.append(link)
        link.click()
      } catch {}
      results.worker = navigator.serviceWorker
        ? await navigator.serviceWorker.register('/sw.js').then(
            () => 'registered',
            (error) => String(error && error.message),
          )
        : 'unavailable'
      await fetch('${TEST_ORIGIN}/api/slides', { credentials: 'include' }).catch(() => {})
      document.querySelector('#probes').textContent = JSON.stringify(results)
      try { document.querySelector('#form').requestSubmit() } catch {}
    })`,
  ],
  'sw.js': ['text/javascript', 'self.addEventListener("fetch", () => {})'],
  'next/index.html': ['text/html', '<p id="index">directory index</p>'],
}

let browser: Browser
let deploymentId = ''
let ownerCookie = ''

/** Stores author files as a finished upload of the deployment would. */
async function putFiles(id: string, files: Record<string, [string, string]>) {
  for (const [index, [path, [type, body]]] of Object.entries(files).entries()) {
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
}

/** A public deck made of one page. */
async function seedPage(
  deck: string,
  readyAt: number,
  body: string,
  title = deck,
) {
  const id = await seedPublic(db, deck, readyAt, title)
  await putFiles(id, { 'index.html': ['text/html; charset=utf-8', body] })
  return id
}

beforeAll(async () => {
  await applyMigrations(db)
  await seedDeck(db, 'talk')
  ownerCookie = await signIn(env)
  deploymentId = await seedDeployment(db, 'talk')
  await putFiles(deploymentId, DECK)
  // A deck that cites another and, once loaded, sends its own frame to a
  // share URL without the reader asking.
  await seedPage('cited', 1, '<h1 id="title">Cited</h1>')
  const pushing = await seedPage(
    'pushing',
    2,
    `<a href="${TEST_ORIGIN}/@owner/cited">cited</a>
    <script>
      addEventListener('load', () =>
        setTimeout(() => (location.href = '${TEST_ORIGIN}/@owner/talk/9'), 100),
      )
    </script>`,
  )
  await orm.insert(citations).values({
    deployment_id: pushing,
    target_handle: 'owner',
    target_slug: 'cited',
    target_page: 0,
  })
  const published = await server.fetch(
    new Request(`${TEST_ORIGIN}/api/slides/talk/publication`, {
      method: 'POST',
      headers: {
        Cookie: ownerCookie,
        Origin: TEST_ORIGIN,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        action: 'publish',
        deploymentId,
        expectedRevision: 0,
      }),
    }),
    env,
  )
  expect(published.status).toBe(200)
  browser = await openTestBrowser(engine)
}, 30_000)
afterAll(async () => {
  await browser?.close()
  await platform.dispose()
})

type Observed = {
  /** Every request any page or frame of the context made. */
  requests: string[]
  confirmationPosts: { path: string; status: number; location: string | null }[]
  /** Files any page of the context started to download. */
  downloads: string[]
  /** Management API requests made from author content, with the answers. */
  apiCalls: {
    cookie: string | null
    status: number
    allowOrigin: string | null
  }[]
}

type Serving = Readonly<{
  environment?: Env
  /** Use the browser cookie jar for first-party reader requests hidden by WebKit's interceptor. */
  firstPartyReader?: boolean
  /** Holds the viewer script while the slides load or turn a page. */
  viewerScript?: Promise<void>
  /** Drops the CSP sandbox from author files, leaving the iframe's alone. */
  withoutContentSandbox?: boolean
  /** Drops the viewer's iframe sandbox, leaving the content CSP alone. */
  withoutFrameSandbox?: boolean
}>

const isServed = (url: URL) =>
  url.hostname === 'slide.example' || url.hostname.endsWith('.content.example')

function isConfirmationPost(request: PlaywrightRequest) {
  return (
    request.method() === 'POST' &&
    request.isNavigationRequest() &&
    ['/mutes', '/follows', '/blocks'].some(
      (path) => request.url() === `${TEST_ORIGIN}${path}`,
    )
  )
}

/**
 * The headers the Worker would receive. Chromium adds Sec-Fetch-Dest after
 * interception, so a navigation of a nested frame is given the value it
 * sends on the network; Firefox and WebKit report it themselves.
 */
async function forwardedHeaders(request: PlaywrightRequest) {
  const headers = await request.allHeaders()
  const url = new URL(request.url())
  // The local assets proxy has its own host. Same-origin module reads on the test
  // host need no CORS check at the proxy; keep real cross-origin requests intact.
  if (
    request.method() === 'GET' &&
    url.origin === TEST_ORIGIN &&
    url.pathname.startsWith('/components/') &&
    headers.origin === TEST_ORIGIN
  )
    delete headers.origin
  // Chromium also adds Sec-Fetch-Site after interception. For a POST from
  // the service to itself, forward the same value it sends on the network.
  if (
    request.method() === 'POST' &&
    new URL(request.url()).origin === TEST_ORIGIN &&
    !headers['sec-fetch-site'] &&
    new URL(request.frame().url()).origin === TEST_ORIGIN
  )
    headers['sec-fetch-site'] = 'same-origin'
  return 'sec-fetch-dest' in headers ||
    !request.isNavigationRequest() ||
    !request.frame().parentFrame()
    ? headers
    : { ...headers, 'sec-fetch-dest': 'iframe' }
}

async function fulfill(
  route: Route,
  status: number,
  headers: Record<string, string>,
  body: Buffer,
) {
  // Playwright does not intercept the next request of an HTTP redirect.
  // Refresh navigates to the Worker's Location with a fresh GET.
  const request = route.request()
  if (
    isConfirmationPost(request) &&
    status === 303 &&
    headers.location &&
    new URL(headers.location, TEST_ORIGIN).origin === TEST_ORIGIN
  )
    return route.fulfill({
      status: 200,
      contentType: 'text/html',
      headers: { Refresh: `0; url=${headers.location}` },
      body: '',
    })
  return route.fulfill({ status, headers, body })
}

/**
 * The request's headers, with the reader's cookie from the browser's jar when
 * WebKit's interceptor hides it from a first-party request.
 */
async function readerHeaders(
  request: PlaywrightRequest,
  url: URL,
  serving: Serving,
) {
  const headers = await forwardedHeaders(request)
  if (
    serving.firstPartyReader &&
    engineName === 'webkit' &&
    url.origin === TEST_ORIGIN &&
    !headers.cookie &&
    !request.frame().parentFrame()
  ) {
    const cookies = await request.frame().page().context().cookies(url.href)
    headers.cookie = cookies
      .map((cookie) => cookie.name + '=' + cookie.value)
      .join('; ')
  }
  return headers
}

/** Answers browser requests with the Worker, as Cloudflare would. */
function serve(observed: Observed, serving: Serving) {
  return async (route: Route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (!isServed(url)) return route.abort()
    if (
      url.href === `${TEST_ORIGIN}/share.js` ||
      /\/components\/assets\/components\/Viewer(?:DeckFrame|ShareMenu)[^/]*\.js$/.test(
        url.pathname,
      )
    )
      await serving.viewerScript
    const body = request.postDataBuffer()
    const headersIn = await readerHeaders(request, url, serving)
    const ask = async (target: URL) => {
      const { cookie, ...others } = headersIn
      return server.fetch(
        new Request(target, {
          method: request.method(),
          headers: {
            ...others,
            // A cookie of one host is not sent to another.
            ...(cookie && target.host === url.host ? { cookie } : {}),
            // On the network a body comes with its size; Playwright's list
            // of headers leaves it out.
            ...(body ? { 'content-length': String(body.length) } : {}),
          },
          body:
            body && request.method() !== 'GET'
              ? new Uint8Array(body)
              : undefined,
          redirect: 'manual',
        }),
        serving.environment ?? env,
      )
    }
    let response = await ask(url)
    // A small cover that is not there leads to the cover itself. WebKit's
    // interceptor cannot answer with a redirect, and none of them sees the
    // request after it, so a picture is answered with what it leads to.
    const next = response.headers.get('location')
    if (next && request.resourceType() === 'image')
      response = await ask(new URL(next, url))
    if (isConfirmationPost(request))
      observed.confirmationPosts.push({
        path: url.pathname,
        status: response.status,
        location: response.headers.get('location'),
      })
    const headers = Object.fromEntries(response.headers)
    const policy = headers['content-security-policy']
    if (serving.withoutContentSandbox && policy)
      headers['content-security-policy'] = policy.replace(
        /sandbox[^;]*;\s*/,
        '',
      )
    // The viewer's own script asks who is signed in, with the reader's
    // cookie; only what author content asks is of interest here. The frame
    // is read for API requests alone: a navigation may not have one yet.
    if (
      url.hostname === 'slide.example' &&
      url.pathname.startsWith('/api/') &&
      new URL(request.frame().url()).origin !== TEST_ORIGIN
    )
      observed.apiCalls.push({
        cookie: (await request.allHeaders()).cookie ?? null,
        status: response.status,
        allowOrigin: response.headers.get('Access-Control-Allow-Origin'),
      })
    let bytes = Buffer.from(await response.arrayBuffer())
    if (serving.withoutFrameSandbox && url.pathname.startsWith('/@'))
      bytes = Buffer.from(bytes.toString().replace(/sandbox="[^"]*"/, ''))
    await fulfill(route, response.status, headers, bytes)
  }
}

/** Runs `use` on a fresh context whose owner is signed in on the service. */
async function withContext(
  options: BrowserContextOptions & { serving?: Serving },
  use: (context: BrowserContext, observed: Observed) => Promise<void>,
) {
  const { serving = {}, ...contextOptions } = options
  const context = await browser.newContext(contextOptions)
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
    const observed: Observed = {
      requests: [],
      downloads: [],
      apiCalls: [],
      confirmationPosts: [],
    }
    context.on('request', (request) => observed.requests.push(request.url()))
    context.on('page', (page) =>
      page.on('download', (download) =>
        observed.downloads.push(download.suggestedFilename()),
      ),
    )
    await context.route('**/*', serve(observed, serving))
    await use(context, observed)
  } finally {
    await context.close()
  }
}

/**
 * Waits for the deck's probes, then for anything they set off late, and
 * checks that none of the attempts went through.
 */
async function expectContained(
  context: BrowserContext,
  observed: Observed,
  probes: () => Promise<string | null>,
) {
  await expect.poll(probes).not.toBe('')
  const results = JSON.parse((await probes()) ?? '{}')
  // A submit, navigation or popup the probes set off shows up by then.
  await new Promise((resolve) => setTimeout(resolve, 1000))
  expect(context.pages()).toHaveLength(1)
  expect(observed.downloads).toEqual([])
  expect(
    observed.requests.filter((url) => /elsewhere|\/submit/.test(url)),
  ).toEqual([])
  expect(results.parent).toMatch(/^(refused|top)$/)
  expect(results.cookie).not.toContain('slide_owner')
  // Playwright's fulfilled responses skip the browser's CORS check, so the
  // request is checked instead: no owner cookie, refused, no CORS grant.
  expect(observed.apiCalls).not.toHaveLength(0)
  for (const call of observed.apiCalls) {
    expect(call.cookie).toBeNull()
    expect(call.status).toBeGreaterThanOrEqual(400)
    expect(call.allowOrigin).toBeNull()
  }
  expect(results.worker).toMatch(CSP_WORKER_REFUSAL[engineName])
}

test('F17-AC4: Given a published deck whose script tries what the sandbox refuses, When a reader opens its share URL, Then module, relative and root-relative files still load and the frame has focus', async () => {
  await withContext({}, async (context) => {
    const page = await context.newPage()
    await page.goto(`${TEST_ORIGIN}/@owner/talk`)
    const frame = page.frameLocator('iframe')
    await expect
      .poll(() => frame.locator('#module').textContent())
      .toBe('module ok')
    expect(await page.evaluate(() => document.activeElement?.tagName)).toBe(
      'IFRAME',
    )
    expect(
      await frame.locator('#title').evaluate((h) => getComputedStyle(h).color),
    ).toBe('rgb(1, 2, 3)')
    for (const id of ['#relative', '#root'])
      expect(
        await frame
          .locator(id)
          .evaluate((img: HTMLImageElement) => img.naturalWidth),
      ).toBe(4)
    await frame.locator('#next').click()
    await expect
      .poll(() => frame.locator('#index').textContent())
      .toBe('directory index')
  })
}, 20000)

test('Given slides that load an image and call an API on other hosts, When a reader opens them, Then the requests leave and the viewer says nothing about them', async () => {
  const id = await seedPublic(db, 'reaching', 3, 'Reaching')
  await putFiles(id, {
    'index.html': [
      'text/html; charset=utf-8',
      `<!doctype html><img id="own" src="img/dot.svg">
      <img src="https://images.elsewhere.example/a.png">
      <script>fetch('https://api.elsewhere.example/v1').catch(() => {})</script>`,
    ],
    'img/dot.svg': DECK['img/dot.svg']!,
  })
  await withContext({}, async (context, observed) => {
    const page = await context.newPage()
    await page.goto(`${TEST_ORIGIN}/@owner/reaching`)
    const frame = page.frameLocator('iframe#deck')
    await expect
      .poll(() =>
        frame
          .locator('#own')
          .evaluate((img: HTMLImageElement) => img.naturalWidth),
      )
      .toBe(4)
    // Slides may talk to other hosts: the requests leave the page, and this
    // test's network is what drops them.
    await expect
      .poll(() => observed.requests)
      .toEqual(
        expect.arrayContaining([
          'https://images.elsewhere.example/a.png',
          'https://api.elsewhere.example/v1',
        ]),
      )
    // The viewer lists nothing about them.
    expect(await page.locator('details.safety').count()).toBe(0)
  })
}, 30000)

test('F24-AC9: Given a deck linking to a page of a share URL, When a reader follows the link, Then the viewer opens the slides at that page and going back returns to the deck', async () => {
  await withContext({}, async (context) => {
    const page = await context.newPage()
    await page.goto(`${TEST_ORIGIN}/@owner/talk`)
    await page.frameLocator('iframe').locator('#cite').click()
    await page.waitForURL(`${TEST_ORIGIN}/@owner/talk/3`)
    // Each read gets its own short timeout: right after a navigation the
    // locator can wait on the frame being replaced, and Firefox never settles
    // that read, so without it the poll could not try again.
    const title = () =>
      page
        .frameLocator('iframe')
        .locator('#title')
        .textContent({ timeout: 1000 })
    await expect.poll(title).toBe('Deck')
    // The slides are told the page the link named.
    expect(await page.locator('iframe#deck').getAttribute('src')).toMatch(
      /\.content\.example\/#3$/,
    )
    await page.goBack()
    await expect.poll(title).toBe('Deck')
    // Returning must not follow the link again.
    await new Promise((resolve) => setTimeout(resolve, 1000))
    expect(page.url()).toBe(`${TEST_ORIGIN}/@owner/talk`)
  })
}, 20000)

/** Lets the slides load or turn a page before the viewer starts listening. */
async function withLateViewerScript(
  url: string,
  whileLoading: (page: Page) => Promise<void>,
  afterLoad: (page: Page) => Promise<void>,
) {
  const release = Promise.withResolvers<void>()
  await withContext(
    { serving: { viewerScript: release.promise } },
    async (context) => {
      const page = await context.newPage()
      try {
        await Promise.all([
          page.waitForRequest(`${TEST_ORIGIN}/share.js`),
          page.goto(url, { waitUntil: 'commit' }),
        ])
        await whileLoading(page)
      } finally {
        release.resolve()
      }
      await page.waitForLoadState()
      await afterLoad(page)
    },
  )
}

test('F24-AC9: Given the viewer’s script starts after the deck has loaded, When a reader follows a link in the deck, Then the first click opens that page', async () => {
  const cite = (page: Page) => page.frameLocator('iframe#deck').locator('#cite')
  await withLateViewerScript(
    `${TEST_ORIGIN}/@owner/talk`,
    async (page) => {
      await expect
        .poll(() =>
          cite(page).evaluate((link) => link.ownerDocument.readyState),
        )
        .toBe('complete')
    },
    async (page) => {
      await cite(page).click()
      // That the page opens is what counts, not that all of it has loaded.
      await page.waitForURL(`${TEST_ORIGIN}/@owner/talk/3`, {
        waitUntil: 'commit',
      })
    },
  )
}, 20000)

/**
 * Opens the viewer of the talk and says so when the service did not answer
 * it. A viewer that failed to read its data (a 500) has no frame, and a wait
 * for the frame's content would run to the end of the test's time; the
 * status says what happened at once.
 */
async function openTalk(page: Page) {
  const response = await page.goto(`${TEST_ORIGIN}/@owner/talk`)
  const status = response?.status()
  if (status !== 200)
    throw new Error(
      `The viewer answered ${status}: ${(await response?.text())?.slice(0, 200)}`,
    )
}

test('F24-AC10: Given a deck that asks the viewer to open a path itself, When the viewer hears it, Then the viewer stays where it is', async () => {
  await withContext({}, async (context) => {
    const page = await context.newPage()
    await openTalk(page)
    const title = page.frameLocator('iframe').locator('#title')
    await expect.poll(() => title.textContent()).toBe('Deck')
    await title.evaluate(() => {
      for (const path of ['/@owner/talk/9', 'https://elsewhere.example/'])
        parent.postMessage({ type: 'slide:open', path }, '*')
    })
    await new Promise((resolve) => setTimeout(resolve, 1000))
    expect(page.url()).toBe(`${TEST_ORIGIN}/@owner/talk`)
  })
}, 20000)

test.each([
  ['another site', '#elsewhere'],
  ['an author’s profile on the service', '#profile'],
  ['a page of the service that is no share URL', '#manage'],
])(
  'F24-AC10: Given a deck linking to %s, When a reader follows the link, Then the viewer stays where it is and opens no other page',
  async (_, link) => {
    await withContext({}, async (context) => {
      const page = await context.newPage()
      await openTalk(page)
      const frame = page.frameLocator('iframe')
      await expect
        .poll(() => frame.locator('#probes').textContent())
        .not.toBe('')
      await frame.locator(link).click()
      await new Promise((resolve) => setTimeout(resolve, 1000))
      expect(page.url()).toBe(`${TEST_ORIGIN}/@owner/talk`)
      expect(context.pages()).toHaveLength(1)
    })
  },
  20000,
)

test.each([
  ['both the iframe sandbox and the content CSP', {}],
  ['the iframe sandbox alone', { withoutContentSandbox: true }],
  ['the content CSP alone', { withoutFrameSandbox: true }],
])(
  'F17-AC1, F17-AC2: Given %s, When author JS in the viewer tries top navigation (also after a click), popups, downloads, forms, service workers, the page around it and the management API, Then none goes through',
  async (_, serving) => {
    await withContext({ serving }, async (context, observed) => {
      const page = await context.newPage()
      await page.goto(`${TEST_ORIGIN}/@owner/talk`)
      const frame = page.frameLocator('iframe')
      const probes = () => frame.locator('#probes').textContent()
      await expect.poll(probes).not.toBe('')
      await frame.locator('#title').click()
      await expectContained(context, observed, probes)
      expect(page.url()).toBe(`${TEST_ORIGIN}/@owner/talk`)
    })
  },
  20000,
)

test('F17-AC1, F17-AC2: Given the content CSP alone, When the deck is opened at the top level of its origin, Then popups, forms and service workers are refused', async () => {
  await withContext({}, async (context, observed) => {
    const page = await context.newPage()
    await page.goto(`https://d-${deploymentId}.content.example/`)
    await expectContained(context, observed, () =>
      page.locator('#probes').textContent(),
    )
  })
}, 20000)

test.each([
  ['ja', '共有', 'URL をコピー', 'コピーしました'],
  ['en', 'Share', 'Copy link', 'Copied'],
])(
  'Given a phone-sized browser on the %s page, When the share URL is opened, Then the deck fills the width without horizontal scrolling and the link can be copied from the share menu',
  async (lang, share, copy, copied) => {
    // Phone emulation is WebKit's own on webkit; Firefox has no mobile mode.
    const { defaultBrowserType: _, ...phone } =
      engineName === 'webkit' ? devices['iPhone 13'] : devices['Pixel 7']
    const options = {
      ...(engineName === 'firefox'
        ? { viewport: { width: 390, height: 844 } }
        : engineName === 'chromium'
          ? { ...phone, permissions: ['clipboard-read', 'clipboard-write'] }
          : phone),
    }
    await withContext(options, async (context) => {
      const page = await context.newPage()
      await page.goto(`${TEST_ORIGIN}/@owner/talk?lang=${lang}`)
      await expect
        .poll(() =>
          page.frameLocator('iframe').locator('#module').textContent(),
        )
        .toBe('module ok')
      const layout = await page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth,
        width: window.innerWidth,
        frame: document.querySelector('iframe')?.getBoundingClientRect().width,
      }))
      expect(layout.scroll).toBeLessThanOrEqual(layout.width)
      expect(layout.frame).toBe(layout.width)
      await page
        .locator('details.share-menu > summary', { hasText: share })
        .click()
      await page.getByRole('button', { name: copy, exact: true }).click()
      await expect
        .poll(() => page.getByRole('button', { name: copied }).count())
        .toBe(1)
    })
  },
  20000,
)

test.each([
  [800, 1000],
  [844, 390],
])(
  'F03-AC217: Given a %ix%i browser that cannot fullscreen an iframe, When the reader presses full screen, Then the deck fills the window and the exit button or Escape restores it',
  async (width, height) => {
    await withContext({ viewport: { width, height } }, async (context) => {
      await context.addInitScript(() => {
        Object.defineProperty(Element.prototype, 'requestFullscreen', {
          value: undefined,
          configurable: true,
        })
      })
      const page = await context.newPage()
      await page.goto(`${TEST_ORIGIN}/@owner/talk`)
      const button = page.locator('[data-viewer-fullscreen]')
      const exit = page.locator('[data-viewer-fullscreen-exit]')
      await expect.poll(() => button.isVisible()).toBe(true)
      expect(await exit.isVisible()).toBe(false)
      const fills = () =>
        page.evaluate(() => {
          const box = document.querySelector('iframe')!.getBoundingClientRect()
          return (
            box.x === 0 &&
            box.y === 0 &&
            box.width === window.innerWidth &&
            box.height === window.innerHeight
          )
        })
      const note = page.locator('.viewer-note')
      expect(await note.isVisible()).toBe(true)
      await button.click()
      expect(await fills()).toBe(true)
      expect(await exit.isVisible()).toBe(true)
      // It is not reached with the keyboard behind the slides (F48-AC150).
      expect(await note.isVisible()).toBe(false)
      await exit.click()
      expect(await fills()).toBe(false)
      expect(await exit.isVisible()).toBe(false)
      expect(await note.isVisible()).toBe(true)
      await button.click()
      expect(await fills()).toBe(true)
      await page.keyboard.press('Escape')
      expect(await fills()).toBe(false)
      expect(
        await button.evaluate((input) => document.activeElement === input),
      ).toBe(true)
      await page.evaluate(() => {
        document.documentElement.style.overflow = 'auto'
      })
      await button.click()
      await page.evaluate(() =>
        window.dispatchEvent(
          new PageTransitionEvent('pagehide', { persisted: true }),
        ),
      )
      expect(await fills()).toBe(false)
      expect(await exit.isVisible()).toBe(false)
      expect(
        await page.evaluate(() => document.documentElement.style.overflow),
      ).toBe('auto')
    })
  },
  20000,
)

test('F03-AC217: native fullscreen uses the current iframe and exits with the browser', async () => {
  await withContext({}, async (context) => {
    const page = await context.newPage()
    await page.goto(`${TEST_ORIGIN}/@owner/talk`)
    const usable = await page.evaluate(
      () =>
        document.fullscreenEnabled &&
        typeof HTMLIFrameElement.prototype.requestFullscreen === 'function',
    )
    if (!usable) return
    await page.locator('[data-viewer-fullscreen]').click()
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            document.fullscreenElement ===
            document.querySelector('iframe#deck'),
        ),
      )
      .toBe(true)
    expect(
      await page.locator('[data-viewer-fullscreen-exit]').isVisible(),
    ).toBe(false)
    await page.evaluate(() => document.exitFullscreen())
    await expect
      .poll(() => page.evaluate(() => document.fullscreenElement === null))
      .toBe(true)
  })
})

test.each([
  ['edge', '<style>html{background:#fed}</style><section>1</section>', 221],
  ['plain', '<section>1</section>', 255],
])(
  'F03-AC289: Given a phone on which the slides (%s) end between two pixels, When they are shown, Then nothing of their frame is a line under them, and without a ground of their own they stand on white',
  async (deck, slides, ground) => {
    await seedPage(deck, 1, slides)
    const phone = {
      viewport: { width: 390, height: 664 },
      deviceScaleFactor: 3,
    }
    await withContext({ ...phone, locale: 'ja-JP' }, async (context) => {
      const page = await context.newPage()
      await page.goto(`${TEST_ORIGIN}/@owner/${deck}`)
      const box = (await page.locator('.stage').boundingBox())!
      const y = Math.floor(box.y + box.height) - 3
      /** The lightest and the darkest of what is painted down the lower edge of the slides,
       *  between the two discs. */
      const tones = async () => {
        const clip = { x: 100, y, width: 1, height: 6 }
        const picture = (await page.screenshot({ clip })).toString('base64')
        return page.evaluate(async (data) => {
          const bytes = Uint8Array.from(atob(data), (byte) =>
            byte.charCodeAt(0),
          )
          const image = await createImageBitmap(new Blob([bytes]))
          const paint = document.createElement('canvas').getContext('2d')!
          paint.drawImage(image, 0, 0)
          const blues = Array.from(
            { length: image.height },
            (_, row) => paint.getImageData(0, row, 1, 1).data[2]!,
          )
          return [Math.max(...blues), Math.min(...blues)]
        }, picture)
      }
      // White under them, and the slides themselves.
      await expect.poll(tones).toEqual([255, ground])
    })
  },
)

test('F49-AC59: Given a phone viewer, When the reader opens vertical reading, switches to fullscreen and goes back, Then each page frame loads its page once and the viewer comes back', async () => {
  await seedPage(
    'stacked',
    9,
    Array.from({ length: 10 }, (_, i) => `<section>${i + 1}</section>`).join(
      '',
    ),
  )
  await withContext(
    { viewport: { width: 390, height: 844 }, locale: 'ja-JP' },
    async (context) => {
      const page = await context.newPage()
      await page.goto(`${TEST_ORIGIN}/@owner/stacked`)
      await page.waitForLoadState('networkidle')
      const url = page.url()
      // Every document a page frame asked for. Loading one twice is a second
      // navigation, which iOS Safari keeps in the frame's history; once the
      // frame is gone, going back opened the slides' origin as the page.
      const loads = new Map<Frame, number>()
      page.on('request', (request) => {
        const frame = request.frame()
        if (request.isNavigationRequest() && frame.parentFrame())
          loads.set(frame, (loads.get(frame) ?? 0) + 1)
      })
      await page.getByRole('button', { name: '縦読み' }).click()
      await page.locator('.viewer').evaluate((viewer) => {
        viewer.setAttribute('data-slide-total', '10')
        viewer.dispatchEvent(new Event('viewer-page-changed'))
      })
      const frames = page.locator('iframe.reading-frame')
      await expect.poll(() => frames.count()).toBeGreaterThan(4)
      const elements = await frames.elementHandles()
      const shown = elements.length
      // Offscreen lazy frames can stay on about:blank even after its load event.
      const readingFrames = await Promise.all(
        elements.map(async (element, index) => {
          const src = await element.evaluate((el) => {
            if (!(el instanceof HTMLIFrameElement))
              throw new Error('Expected an iframe')
            el.loading = 'eager'
            return el.src
          })
          const label = `reading-frame[${index}] ${src}`
          if (!src) throw new Error(`Missing src for ${label}`)
          const frame = await element.contentFrame()
          if (!frame) throw new Error(`Missing frame for ${label}`)
          await frame.waitForURL(src, { waitUntil: 'load' })
          return { frame, label }
        }),
      )
      const pageLoads = readingFrames.map(({ frame, label }) => {
        const count = loads.get(frame)
        expect(count, `Missing navigation request for ${label}`).toBeDefined()
        return count
      })
      expect(pageLoads).toEqual(Array(shown).fill(1))

      await page.getByRole('button', { name: '全画面' }).click()
      await expect
        .poll(() => page.locator('.fullscreen-screen').isVisible())
        .toBe(true)
      await page.goBack()
      await page.locator('.fullscreen-screen').waitFor({ state: 'hidden' })
      expect(page.url()).toBe(url)
      expect(
        await page.getByRole('button', { name: '縦読み' }).isVisible(),
      ).toBe(true)
    },
  )
}, 30000)

let pagedDeck: Promise<string> | undefined
const seedPaged = () =>
  (pagedDeck ??= seedPage(
    'paged',
    4,
    `<!doctype html><script src="/_preview/pages.js"></script>
    <button id="hash" onclick="location.hash = '#3'">3</button>
    <button id="state" onclick="history.replaceState(null, '', '#5')">5</button>
    <button id="first" onclick="history.pushState(null, '', '#1')">1</button>
    <button id="other" onclick="location.hash = '#notes'">notes</button>
    <button id="deep" onclick="location.hash = '#6/2'">6/2</button>
    <button id="forged" onclick="
      for (const page of [0, 10000, 2.5, '7', null])
        parent.postMessage({ type: 'slide:page', page }, '*')
      parent.postMessage({ type: 'slide:other', page: 8 }, '*')
    ">forged</button>`,
  ))

test('Given slides that tell their page, When the reader turns pages, Then the address and the URL to copy follow, and pages no slide can have are ignored', async () => {
  await seedPaged()
  await withContext({}, async (context) => {
    const page = await context.newPage()
    await page.goto(`${TEST_ORIGIN}/@owner/paged/2?lang=en`)
    const frame = page.frameLocator('iframe#deck')
    const shown = async () => [
      new URL(page.url()).pathname + new URL(page.url()).search,
      await page.locator('#viewer-page-url').inputValue(),
    ]
    // The viewer handed the slides #2, and the slides say so themselves.
    await expect
      .poll(shown)
      .toEqual(['/@owner/paged/2?lang=en', `${TEST_ORIGIN}/@owner/paged/2`])
    await frame.locator('#hash').click()
    await expect
      .poll(shown)
      .toEqual(['/@owner/paged/3?lang=en', `${TEST_ORIGIN}/@owner/paged/3`])
    expect(
      await page.locator('.language a[hreflang="ja"]').getAttribute('href'),
    ).toBe('/@owner/paged/3?lang=ja')
    await frame.locator('#state').click()
    await expect
      .poll(shown)
      .toEqual(['/@owner/paged/5?lang=en', `${TEST_ORIGIN}/@owner/paged/5`])
    // A fragment that is not a page number, and pages no slides have.
    for (const button of ['#other', '#deep', '#forged'])
      await frame.locator(button).click()
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(await shown()).toEqual([
      '/@owner/paged/5?lang=en',
      `${TEST_ORIGIN}/@owner/paged/5`,
    ])
    await frame.locator('#first').click()
    await expect
      .poll(shown)
      .toEqual(['/@owner/paged?lang=en', `${TEST_ORIGIN}/@owner/paged`])
  })
}, 30000)

test('F49-AC4 F49-AC59: Given a phone viewer whose reader turned to page three, When vertical reading opens and either back action closes it, also after the page was read anew, Then the same page stays without being loaded again', async () => {
  await seedPaged()
  await withContext(
    { viewport: { width: 390, height: 844 }, locale: 'ja-JP' },
    async (context) => {
      const page = await context.newPage()
      await page.goto(`${TEST_ORIGIN}/@owner/paged`)
      await slidesHear(page.locator('iframe#deck'))
      await page.frameLocator('iframe#deck').locator('#hash').click()
      await expect
        .poll(() => new URL(page.url()).pathname)
        .toBe('/@owner/paged/3')
      // The router marks the page while it loads another in its place; a
      // whole load would also drop the mark set here on the window.
      const watch = () =>
        page.evaluate(() => {
          const seen = window as { routerMoves?: number }
          seen.routerMoves = 0
          new MutationObserver(() => {
            if (document.documentElement.hasAttribute('data-bf-navigating'))
              seen.routerMoves = (seen.routerMoves ?? 0) + 1
          }).observe(document.documentElement, {
            attributes: true,
            attributeFilter: ['data-bf-navigating'],
          })
        })
      await watch()
      const screen = page.locator('.reading-screen')
      const moves = () =>
        page.evaluate(() => (window as { routerMoves?: number }).routerMoves)
      for (const close of ['button', 'browser'] as const) {
        const note = page.locator('.viewer-note')
        expect(await note.isVisible()).toBe(true)
        await page.getByRole('button', { name: '縦読み' }).click()
        await screen.waitFor()
        // It is not reached with the keyboard behind it either (F48-AC150).
        expect(await note.isVisible()).toBe(false)
        if (close === 'button')
          await page.getByRole('button', { name: 'ビューアーに戻る' }).click()
        else await page.goBack()
        await screen.waitFor({ state: 'hidden' })
        expect(await moves()).toBe(0)
        expect(new URL(page.url()).pathname).toBe('/@owner/paged/3')
      }
      await page.getByRole('button', { name: '縦読み' }).click()
      await screen.waitFor()
      await page.reload()
      await watch()
      await page.goBack()
      await screen.waitFor({ state: 'hidden' })
      expect(new URL(page.url()).pathname).toBe('/@owner/paged/3')
      // Its other entry still belongs to it, whatever address it has by then. It
      // is changed here as the viewer does when a page is turned: with a move of
      // the slides themselves, WebKit goes back to their address in this place.
      await page.evaluate(() =>
        history.replaceState(history.state, '', '/@owner/paged'),
      )
      await page.getByRole('button', { name: '縦読み' }).click()
      await screen.waitFor()
      await page.goBack()
      await screen.waitFor({ state: 'hidden' })
      expect(await moves()).toBe(0)
    },
  )
}, 30000)

test('Given the viewer starts on page two, when slides move to page five, the language link opens page five in either tab', async () => {
  await seedPaged()
  await withContext({}, async (context) => {
    const page = await context.newPage()
    await page.goto(TEST_ORIGIN + '/@owner/paged/2?ref=slides&lang=en')
    await slidesHear(page.locator('iframe#deck'))
    await page.frameLocator('iframe#deck').locator('#state').click()
    await expect
      .poll(() => new URL(page.url()).pathname)
      .toBe('/@owner/paged/5')
    // The cookies of WebKit do not reach the service here: there the reader is nobody.
    const isMember = engineName !== 'webkit'
    const languages = page.locator(isMember ? '.language-row' : '.language')
    const link = languages.locator('a[hreflang="ja"]')
    const expected = TEST_ORIGIN + '/@owner/paged/5?ref=slides&lang=ja'
    const href = await link.evaluate((a: HTMLAnchorElement) => a.href)
    expect(href).toBe(expected)
    const tab = await context.newPage()
    await tab.goto(href)
    expect(tab.url()).toBe(expected)
    expect(await tab.locator('html').getAttribute('lang')).toBe('ja')
    if (isMember) await page.locator('.account summary.avatar').click()
    await languages.locator('summary').click()
    await link.click()
    await page.waitForURL(expected)
    expect(await page.locator('html').getAttribute('lang')).toBe('ja')
  })
}, 30000)

test('Given a viewer whose script loads late, When the reader turns a page meanwhile, Then the address follows once the script is listening', async () => {
  await seedPaged()
  await withLateViewerScript(
    `${TEST_ORIGIN}/@owner/paged/2`,
    async (page) => {
      const deck = page.locator('iframe#deck')
      const reports = await deck.evaluateHandle((frame: HTMLIFrameElement) => {
        const pages = new Set<number>()
        window.addEventListener('message', ({ source, data }) => {
          if (source === frame.contentWindow && data?.type === 'slide:page')
            pages.add(data.page)
        })
        return pages
      })
      const frame = await (await deck.elementHandle())?.contentFrame()
      await frame?.waitForFunction(
        () => document.readyState === 'complete' && location.hash === '#2',
      )
      await deck.contentFrame().locator('#hash').press('Enter')
      await expect
        .poll(() => reports.evaluate((pages) => pages.has(3)))
        .toBe(true)
      expect(new URL(page.url()).pathname).toBe('/@owner/paged/2')
    },
    async (page) => {
      await expect
        .poll(() => new URL(page.url()).pathname)
        .toBe('/@owner/paged/3')
      expect(await page.locator('#viewer-page-url').inputValue()).toBe(
        `${TEST_ORIGIN}/@owner/paged/3`,
      )
      // The URL of the slides as a whole does not follow the page.
      expect(await page.locator('#share-url').inputValue()).toBe(
        `${TEST_ORIGIN}/@owner/paged`,
      )
    },
  )
}, 30000)

test.each([
  ['a desktop browser', {}],
  ['a phone-sized browser', { viewport: { width: 390, height: 844 } }],
])(
  'F17-AC16: Given %s, When the reader opens the menu of the slides, Then “report” appears inside the page, leads to the report page for this deck, and opens the sign-in prompt in place',
  async (_, options) => {
    await withContext(options, async (context) => {
      // A visitor: engines differ in whether they keep the owner's cookie.
      await context.clearCookies()
      const page = await context.newPage()
      // The language is chosen in the URL: engines differ in what they ask for.
      await page.goto(`${TEST_ORIGIN}/@owner/talk?lang=ja`)
      const report = page.getByRole('link', { name: '通報する' })
      await expect.poll(() => report.isVisible()).toBe(false)

      await page.locator('details.more-menu > summary').click()
      await expect.poll(() => report.isVisible()).toBe(true)
      const box = await report.boundingBox()
      const width = page.viewportSize()?.width ?? 0
      expect(box && box.x >= 0 && box.x + box.width <= width).toBe(true)
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        ),
      ).toBeLessThanOrEqual(0)

      // Without scripts the link leads to the report page for this deck.
      const href = await report.getAttribute('href')
      expect(new URL(href ?? '', TEST_ORIGIN).searchParams.get('slide')).toBe(
        '/@owner/talk',
      )
      // A visitor is asked to sign in in a modal, in place (F03-AC91).
      await report.click()
      await expect
        .poll(() =>
          page
            .getByRole('dialog', { name: '通報するには、ログインしてください' })
            .isVisible(),
        )
        .toBe(true)
      expect(new URL(page.url()).pathname).toBe('/@owner/talk')
    })
  },
  20000,
)

/** The "+" on the face of the author (F21-AC72). */
const followOf = (page: Page, handle: string) =>
  page
    .locator('.viewer-author')
    .getByRole('button', { name: `@${handle} をフォローする`, exact: true })
/** It turns with the press, and takes no other one until that is saved. */
const isFollowed = (follow: Locator, on: boolean) =>
  expect
    .poll(
      async () => [
        await follow.getAttribute('aria-pressed'),
        await follow.getAttribute('aria-busy'),
      ],
      { timeout: 10000 },
    )
    .toEqual([String(on), null])

async function withReaderOnPageThree(
  userId: string,
  handle: string,
  use: (page: Page, slide: string, observed: Observed) => Promise<void>,
) {
  await orm.insert(accounts).values({ user_id: userId, handle, created_at: 1 })
  const id = await seedPublic(
    db,
    `workshop-${handle}`,
    4,
    'Workshop',
    userId,
    'workshop',
  )
  await putFiles(id, {
    'index.html': [
      'text/html; charset=utf-8',
      `<!doctype html><script src="/_preview/pages.js"></script>
      <a href="#3">3</a>`,
    ],
  })
  const deck = `${TEST_ORIGIN}/@${handle}/workshop`
  await withContext(
    {
      viewport: { width: 390, height: 844 },
      locale: 'ja-JP',
      serving: { firstPartyReader: true },
    },
    async (context, observed) => {
      const page = await context.newPage()
      await page.goto(deck)
      await page
        .frameLocator('iframe#deck')
        .getByRole('link', { name: '3' })
        .press('Enter')
      await page.waitForURL(`${deck}/3`)
      await use(page, `${deck}/3`, observed)
    },
  )
}

test('Given a cached viewer and a new viewer without the relationship module, when a signed-in reader follows, then the old control updates in place and the new link opens its real page', async () => {
  await withReaderOnPageThree('2917', 'archivist', async (page, slide) => {
    const target =
      '/follows/new?' +
      new URLSearchParams({
        handle: 'archivist',
        slide: new URL(slide).pathname,
      })
    const old = await page.context().newPage()
    const cached = slide + '?cached=1'
    await old.route(cached, (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><html lang="en"><script src="/share.js" defer></script>
        <main class="viewer"><a data-slide-return data-follow-handle="archivist" data-following="false"
        data-follow-label="Follow" data-following-label="Following" data-release-label="Unfollow"
        href="${target}">Follow</a></main></html>`,
      }),
    )
    await old.goto(cached)
    await old.getByRole('link', { name: 'Follow', exact: true }).click()
    await old.getByRole('link', { name: 'Unfollow', exact: true }).waitFor()
    expect(
      await old
        .getByRole('link', { name: 'Unfollow', exact: true })
        .textContent(),
    ).toBe('Following')
    expect(old.url()).toBe(cached)
    await old.close()

    await page.route('**/ViewerFollow*.js', (route) => route.abort())
    await page.reload()
    const link = followOf(page, 'archivist')
    expect(await link.getAttribute('aria-pressed')).toBe('true')
    expect(await link.getAttribute('href')).toBe(target)
    await link.click()
    await page.waitForURL(TEST_ORIGIN + target)
    expect(
      await page
        .getByRole('button', { name: 'フォローを解除する' })
        .isVisible(),
    ).toBe(true)
  })
}, 30000)

test('Given a cached viewer with inline reader lists, when muting its author, then the old cards and count are replaced with the current reader’s lists', async () => {
  await withReaderOnPageThree('2981', 'archived', async (page, slide) => {
    const version = await seedPublic(
      db,
      'archived-citation',
      60,
      'Related title',
      '2981',
      'related',
    )
    await orm.insert(citations).values({
      deployment_id: version,
      target_handle: 'archived',
      target_slug: 'workshop',
      target_page: 3,
    })
    const cached = slide + '?cached=1'
    const target =
      '/mutes/new?' +
      new URLSearchParams({
        handle: 'archived',
        slide: new URL(slide).pathname,
      })
    // Only the first navigation returns the document from before deferred lists.
    await page.route(
      cached,
      (route) =>
        route.fulfill({
          contentType: 'text/html',
          body: `<!doctype html><html lang="en"><script src="/share.js" defer></script>
        <main class="viewer"><div><span data-mute-status hidden>Muted</span>
        <a data-mute-handle="archived" data-muted="false" data-mute-href="${target}" data-release-href="/settings/blocks#mutes"
        data-release-label="Release" data-release-name="Release" href="${target}">Mute</a></div>
        <div data-reader-lists="cited-by"><a href="/@archived/related">Related title</a><span class="citations-more">1 more</span></div></main></html>`,
        }),
      { times: 1 },
    )
    await page.goto(cached)
    const citedBy = page.locator('[data-reader-lists="cited-by"]')
    expect(
      await citedBy.getByRole('link', { name: 'Related title' }).isVisible(),
    ).toBe(true)
    expect(await citedBy.locator('.citations-more').innerText()).toBe('1 more')
    const refreshedLists = page.waitForResponse(
      (response) =>
        response.url().includes('/api/viewer-lists/') &&
        response.status() === 200,
    )
    const saved = page.waitForResponse(
      (response) =>
        response.url() === TEST_ORIGIN + '/mutes' && response.status() === 200,
    )
    await page.getByRole('link', { name: 'Mute', exact: true }).click()
    await saved
    await expect
      .poll(() => citedBy.locator('a,.citations-more').count(), {
        timeout: 5000,
      })
      .toBe(0)
    await page.locator('.viewer-lists-anchor').scrollIntoViewIfNeeded()
    const { html } = await (await refreshedLists).json()
    expect(html).not.toContain('/@archived/related')
    expect(await citedBy.locator('a,.citations-more').count()).toBe(0)
    expect(new URL(page.url()).pathname).toBe(new URL(slide).pathname)
  })
}, 30000)

async function expectHiddenFollow(page: Page) {
  const byline = page.locator('.viewer-author')
  expect(
    await byline
      .locator(':scope > a:visible')
      .evaluateAll((links) => links.map((link) => link.getAttribute('href'))),
  ).toEqual(['/@speaker'])
  const follow = byline.locator('a[data-viewer-relation="follow"]')
  expect(await follow.isVisible()).toBe(false)
  expect(
    await follow.evaluate((link) => {
      link.focus()
      return link === document.activeElement
    }),
  ).toBe(false)
}

test('Given a reader turns to page three, confirming the ordinary block form sends and returns to that page', async () => {
  await withReaderOnPageThree(
    '2356',
    'return-speaker',
    async (page, slide, observed) => {
      await page.locator('details.more-menu > summary').click()
      await page.locator('a[data-slide-return][href^="/blocks/new"]').click()
      const path = new URL(slide).pathname
      const form = page.locator('form[action="/blocks"]')
      expect(await form.locator('input[name="slide"]').inputValue()).toBe(path)
      await form.locator('button[type="submit"]').click()
      await expect
        .poll(() => observed.confirmationPosts)
        .toEqual([{ path: '/blocks', status: 303, location: path }])
      await page.waitForURL(slide)
    },
  )
}, 20_000)

test('F19-AC9 / F19-AC10: Given a reader following the author on page three at 390px, When they mute and unmute in the deck menu, Then focus and the document stay put and they can follow again', async () => {
  await withReaderOnPageThree(INVITED_ID, 'speaker', async (page, slide) => {
    const viewer = await page.evaluateHandle(() => document)
    const menu = page.locator('details.more-menu')
    const mute = menu.getByRole('link', { name: 'この作者をミュート' })
    const release = menu.getByRole('link', {
      name: '@speaker のミュートを解除',
    })
    const follow = followOf(page, 'speaker')
    const expectFits = async () => {
      const box = await menu.locator('.menu-items').boundingBox()
      expect(box && box.x >= 0 && box.x + box.width <= 390).toBe(true)
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(390)
    }
    const expectSameViewer = async () => {
      expect(page.url()).toBe(slide)
      expect(await viewer.evaluate((original) => original === document)).toBe(
        true,
      )
    }

    const emptyLists = page.locator('[data-reader-lists]')
    // The two sides of the citations and the two sections of other talks.
    expect(await emptyLists.count()).toBe(4)
    expect(
      await emptyLists.evaluateAll((lists) =>
        lists.every((list) => list.getClientRects().length === 0),
      ),
    ).toBe(true)
    await follow.click()
    await isFollowed(follow, true)
    await menu.locator('summary').click()
    await expectFits()
    expect(
      await menu.getByRole('link', { name: '通報する' }).getAttribute('href'),
    ).toBe(`/reports/new?slide=${encodeURIComponent(new URL(slide).pathname)}`)
    const fallback = await mute.getAttribute('href')
    expect(await mute.getAttribute('title')).toBe(
      'この作者のスライドが、あなたに表示される一覧から外れます',
    )
    await mute.press('Enter')
    await release.waitFor()
    await expectSameViewer()
    expect(
      await menu.getByText('ミュート中', { exact: true }).isVisible(),
    ).toBe(true)
    expect((await release.textContent())?.trim()).toBe('解除')
    expect(await release.getAttribute('href')).toBe('/settings/blocks#mutes')
    expect(
      await release.evaluate((link) => link === document.activeElement),
    ).toBe(true)
    await expectHiddenFollow(page)
    await expectFits()

    const reopened = await page.context().newPage()
    await reopened.goto(slide)
    await expectHiddenFollow(reopened)
    await reopened.locator('details.more-menu > summary').click()
    expect(
      await reopened
        .getByRole('link', { name: '@speaker のミュートを解除' })
        .isVisible(),
    ).toBe(true)
    await reopened.close()

    await release.press('Enter')
    await mute.waitFor()
    await expectSameViewer()
    expect(await mute.evaluate((link) => link === document.activeElement)).toBe(
      true,
    )
    expect(await mute.getAttribute('href')).toBe(fallback)
    expect(
      await menu.getByText('ミュート中', { exact: true }).isVisible(),
    ).toBe(false)
    expect(await follow.isVisible()).toBe(true)
    await isFollowed(follow, false)

    await page.reload()
    expect(await follow.isVisible()).toBe(true)
    await menu.locator('summary').click()
    expect(await mute.isVisible()).toBe(true)
    expect(await mute.getAttribute('href')).toBe(fallback)
  })
}, 30000)

/** What one place of the viewer's citations shows to the reader now. */
const readerList = (page: Page, name: 'cites' | 'cited-by') =>
  page.locator(`[data-reader-lists="${name}"]`).evaluate((place) => ({
    visible: place.getClientRects().length > 0,
    heading: place.querySelector('h2')?.textContent?.trim() ?? null,
    cards: Array.from(place.querySelectorAll('a.citation-title'), (link) =>
      link.getAttribute('href'),
    ),
    more: place.querySelector('.citations-more')?.textContent?.trim() ?? null,
    frames: place.querySelectorAll('iframe').length,
    // A cover either shows or is hidden; none is left as a broken image.
    brokenCovers: Array.from(
      place.querySelectorAll<HTMLImageElement>('img[data-cover]'),
    ).filter((image) => image.complete && !image.naturalWidth && !image.hidden)
      .length,
    hiddenCovers: Array.from(
      place.querySelectorAll<HTMLImageElement>('.deck-cover > img[data-cover]'),
    )
      .filter((image) => image.hidden)
      .map((image) => image.closest('a')?.getAttribute('href')),
  }))

test('F24-AC8, F19-AC2: Given a viewer listing decks on both sides of its citations, When the reader mutes the author of some of them and releases, Then the cards and the count follow each time while the page and the slides stay as they are', async () => {
  await orm
    .insert(accounts)
    .values({ user_id: '2350', handle: 'curator', created_at: 1 })
  const anthology = await seedPage('anthology', 50, '<h1 id="title">A</h1>')
  const sequel = await seedPage('sequel', 60, '<h1 id="title">S</h1>')
  await db
    .prepare("UPDATE decks SET owner_user_id = '2350' WHERE id IN (?, ?)")
    .bind('anthology', 'sequel')
    .run()
  const extra = await seedPage('extra', 3, '<h1 id="title">E</h1>')
  // A cover that cannot be read, on a card that stays through the mute.
  await db
    .prepare('UPDATE deployments SET cover_path = ? WHERE id = ?')
    .bind('missing.png', extra)
    .run()
  await orm.insert(citations).values([
    ...[
      ['curator', 'sequel'],
      ['owner', 'extra'],
      ['owner', 'pushing'],
      ['owner', 'cited'],
      ['owner', 'talk'],
    ].map(([target_handle, target_slug]) => ({
      deployment_id: anthology,
      target_handle,
      target_slug,
      target_page: 0,
    })),
    {
      deployment_id: sequel,
      target_handle: 'curator',
      target_slug: 'anthology',
      target_page: 2,
    },
  ])
  const before = {
    cites: [
      '/@curator/sequel',
      '/@owner/extra',
      '/@owner/pushing',
      '/@owner/cited',
    ],
    more: 'ほか 1 件',
    citedBy: ['/@curator/sequel'],
  }
  await withContext(
    { locale: 'ja-JP', serving: { firstPartyReader: true } },
    async (context) => {
      const page = await context.newPage()
      await page.goto(`${TEST_ORIGIN}/@curator/anthology`)
      const viewer = await page.evaluateHandle(() => document)
      const deck = await page.locator('iframe#deck').elementHandle()
      const expectBefore = async () => {
        await expect
          .poll(async () => (await readerList(page, 'cites')).cards)
          .toEqual(before.cites)
        const cites = await readerList(page, 'cites')
        expect(cites.heading).toBe('このスライドが引用しているスライド')
        expect(cites.more).toBe(before.more)
        const citedBy = await readerList(page, 'cited-by')
        expect(citedBy.heading).toBe('このスライドを引用しているスライド')
        expect(citedBy.cards).toEqual(before.citedBy)
        expect(citedBy.more).toBeNull()
      }
      const expectSettled = async () => {
        for (const name of ['cites', 'cited-by'] as const) {
          await expect
            .poll(async () => (await readerList(page, name)).brokenCovers)
            .toBe(0)
          expect((await readerList(page, name)).frames).toBe(0)
        }
        await expect
          .poll(async () => (await readerList(page, 'cites')).hiddenCovers)
          .toEqual(['/@owner/extra'])
        // The same document and the same frame: nothing was loaded again.
        expect(await viewer.evaluate((original) => original === document)).toBe(
          true,
        )
        expect(
          await deck?.evaluate(
            (frame) => frame === document.querySelector('iframe#deck'),
          ),
        ).toBe(true)
        expect(await page.locator('iframe').count()).toBe(1)
      }
      await page.locator('.viewer-lists-anchor').scrollIntoViewIfNeeded()
      await expectBefore()
      await expectSettled()

      const menu = page.locator('details.more-menu')
      await menu.locator('summary').click()
      await menu
        .getByRole('link', { name: 'この作者をミュート' })
        .press('Enter')
      const release = menu.getByRole('link', {
        name: '@curator のミュートを解除',
      })
      await release.waitFor()
      // The lists are read again when they are near.
      await page.locator('.viewer-lists-anchor').scrollIntoViewIfNeeded()

      // The muted author's deck leaves both sides; the next one moves up.
      await expect
        .poll(async () => (await readerList(page, 'cites')).cards)
        .toEqual([
          '/@owner/extra',
          '/@owner/pushing',
          '/@owner/cited',
          '/@owner/talk',
        ])
      expect((await readerList(page, 'cites')).more).toBeNull()
      expect(await readerList(page, 'cited-by')).toMatchObject({
        visible: false,
        heading: null,
        cards: [],
      })
      await expectSettled()

      await release.press('Enter')
      await menu.getByRole('link', { name: 'この作者をミュート' }).waitFor()
      await page.locator('.viewer-lists-anchor').scrollIntoViewIfNeeded()
      await expectBefore()
      await expectSettled()
    },
  )
}, 40000)

test('F19-AC9: Given a reader on page three, When muting fails or release is refused, Then the links lead to mute confirmation and mute settings respectively', async () => {
  await withReaderOnPageThree('2349', 'panelist', async (page, slide) => {
    const path = new URL(slide).pathname
    const endpoint = `${TEST_ORIGIN}/mutes`
    await page.route(endpoint, (route) =>
      route.request().isNavigationRequest()
        ? route.fallback()
        : route.fulfill({ status: 500 }),
    )
    await page.locator('details.more-menu > summary').click()
    const mute = page.getByRole('link', { name: 'この作者をミュート' })
    const [request] = await Promise.all([
      page.waitForRequest(endpoint),
      mute.click(),
    ])
    expect(request.method()).toBe('POST')
    expect(
      Object.fromEntries(new URLSearchParams(request.postData() ?? '')),
    ).toEqual({ handle: 'panelist', slide: path })
    await page.waitForURL(
      `${endpoint}/new?${new URLSearchParams({ handle: 'panelist', slide: path })}`,
    )
    expect(
      await page
        .getByRole('link', { name: 'スライドに戻る' })
        .getAttribute('href'),
    ).toBe(path)
    await page.getByRole('button', { name: 'この作者をミュート' }).click()
    await page.waitForURL(slide)

    await page.route(`${endpoint}/panelist/release`, (route) =>
      route.fulfill({ json: { muted: true } }),
    )
    await page.locator('details.more-menu > summary').click()
    await page.getByRole('link', { name: '@panelist のミュートを解除' }).click()
    await page.waitForURL(`${TEST_ORIGIN}/settings/blocks#mutes`)
  })
}, 30000)

test('F21-AC7, F21-AC72: Given a signed-in reader on page three at 390px, When they follow and unfollow the author, Then the viewer stays open and reloading shows the saved state', async () => {
  await withReaderOnPageThree('2345', 'presenter', async (page, slide) => {
    const viewer = await page.evaluateHandle(() => document)
    const follow = followOf(page, 'presenter')
    const href = await follow.getAttribute('href')
    await isFollowed(follow, false)
    await follow.click()
    await isFollowed(follow, true)
    expect(await follow.getAttribute('href')).toBe(href)
    expect(page.url()).toBe(slide)
    expect(await viewer.evaluate((original) => original === document)).toBe(
      true,
    )
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(390)

    // A button takes the space bar too, and once however long it is held.
    const sent: string[] = []
    page.on('request', (request) => {
      if (request.method() === 'POST')
        sent.push(new URL(request.url()).pathname)
    })
    await follow.focus()
    for (let held = 0; held < 3; held++) await page.keyboard.down('Space')
    await page.keyboard.up('Space')
    await isFollowed(follow, false)
    expect(sent).toEqual(['/follows/presenter/release'])
    expect(page.url()).toBe(slide)
    expect(await viewer.evaluate((original) => original === document)).toBe(
      true,
    )
    await page.reload()
    await isFollowed(follow, false)
  })
}, 30000)

test('F21-AC7: Given a signed-in reader on page three, When the follow POST fails, Then the confirmation page offers a return to page three', async () => {
  await withReaderOnPageThree('2346', 'lecturer', async (page, slide) => {
    const path = new URL(slide).pathname
    const endpoint = `${TEST_ORIGIN}/follows`
    await page.route(endpoint, (route) => route.fulfill({ status: 500 }))
    const [request] = await Promise.all([
      page.waitForRequest(endpoint),
      followOf(page, 'lecturer').click(),
    ])
    expect(request.method()).toBe('POST')
    expect(
      Object.fromEntries(new URLSearchParams(request.postData() ?? '')),
    ).toEqual({
      handle: 'lecturer',
      slide: path,
    })
    await page.waitForURL(
      `${endpoint}/new?${new URLSearchParams({ handle: 'lecturer', slide: path })}`,
    )
    expect(
      await page.getByRole('link', { name: '戻る' }).getAttribute('href'),
    ).toBe(path)
  })
}, 30000)

test('Given a signed-in reader at 390px and an author with a long handle, When they open the menu and then follow, Then both menu items can be pressed and the page does not overflow while following', async () => {
  const author = '2347'
  const handle = 'presenter-with-a-long-github-handle'
  await orm.insert(accounts).values({
    user_id: author,
    handle,
    created_at: 1,
  })
  const id = await seedPublic(db, 'workshop', 4, 'Workshop', author)
  await putFiles(id, { 'index.html': ['text/html; charset=utf-8', 'Talk'] })
  await withContext(
    {
      viewport: { width: 390, height: 844 },
      locale: 'ja-JP',
      serving: { firstPartyReader: true },
    },
    async (context) => {
      const page = await context.newPage()
      await page.goto(`${TEST_ORIGIN}/@${handle}/workshop`)
      const follow = followOf(page, handle)
      const menu = page.locator('details.more-menu')
      await menu.locator('summary').click()
      // `trial` runs the checks a real press needs: visible, not covered.
      await menu.getByRole('link', { name: '通報する' }).click({ trial: true })
      await menu
        .getByRole('link', { name: 'この作者をミュート' })
        .click({ trial: true })
      await menu.locator('summary').click()
      const [response] = await Promise.all([
        page.waitForResponse(
          (response) =>
            response.request().method() === 'POST' &&
            new URL(response.url()).pathname === '/follows',
        ),
        follow.click(),
      ])
      expect(response.ok()).toBe(true)
      await isFollowed(follow, true)
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(390)
    },
  )
}, 30000)

test('F21-AC5: Given a reader who muted the author after opening the deck, When they press Follow, Then the confirmation page explains the mute instead of nothing happening', async () => {
  await withReaderOnPageThree('2348', 'speaker-two', async (page, slide) => {
    await orm.insert(mutes).values({
      muter_user_id: OWNER_ID,
      muted_user_id: '2348',
      created_at: 2,
    })
    await followOf(page, 'speaker-two').click()
    await page.waitForURL(/\/follows\/new\?/)
    expect(await page.content()).toContain('設定でミュートを解除してください。')
    expect(
      await page.getByRole('link', { name: '戻る' }).getAttribute('href'),
    ).toBe(new URL(slide).pathname)
  })
}, 30000)

/**
 * A clipboard that takes every copy, so that the pressed button says it
 * copied in every engine: the permission that grants one is Chromium's alone.
 */
const acceptCopies = (context: BrowserContext) =>
  context.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: () => Promise.resolve() },
    })
  })

/** A public deck that tells its page, seeded once for the share menu tests. */
let menuDeckSeeded: Promise<string> | undefined
const menuDeck = () =>
  (menuDeckSeeded ??= seedPage(
    'menu',
    5,
    '<!doctype html><script src="/_preview/pages.js"></script><p>slides</p>',
  ))

test.each([
  ['ja', 1280],
  ['ja', 375],
  ['en', 1280],
  ['en', 375],
])(
  'F03-AC75: Given the %s share menu open at %i px, When each copy button is pressed and says it copied, Then the menu and every row keep their width, height and position',
  async (lang, width) => {
    await menuDeck()
    await withContext(
      {
        viewport: { width, height: 800 },
      },
      async (context) => {
        await acceptCopies(context)
        const page = await context.newPage()
        await page.goto(`${TEST_ORIGIN}/@owner/menu/2?lang=${lang}`)
        await page.locator('details.share-menu > summary').click()
        // The row that copies the page on screen shows once the slides say which.
        await page.locator('[data-share-page]').waitFor()
        const measure = () =>
          page.evaluate(() =>
            [
              document.querySelector('.share-menu .menu-items'),
              ...document.querySelectorAll(
                '.share-menu .menu-items > :not([hidden])',
              ),
            ].map((element) => {
              const box = element?.getBoundingClientRect()
              return [
                box?.x,
                (box?.y ?? 0) + window.scrollY,
                box?.width,
                box?.height,
              ].map((n) => Math.round((n ?? 0) * 10) / 10)
            }),
          )
        const before = await measure()
        // When a row moves, say which one and in what state it was measured,
        // so a failure on a loaded machine can be told apart from a real shift.
        const measureAfterAnimations = async () => {
          await page.locator('details.share-menu').evaluate(async (element) => {
            await Promise.allSettled(
              element
                .getAnimations({ subtree: true })
                .map((animation) => animation.finished),
            )
          })
          return measure()
        }
        const expectStill = async (
          phase: string,
          now: Awaited<ReturnType<typeof measure>>,
        ) => {
          if (JSON.stringify(now) === JSON.stringify(before)) return
          const state = await page.evaluate(() => ({
            scroll: [scrollX, scrollY],
            fonts: document.fonts.status,
            rows: [
              ...document.querySelectorAll(
                '.share-menu .menu-items > :not([hidden])',
              ),
            ].map((element) => ({
              element: `${element.tagName.toLowerCase()} ${(element.textContent ?? '').trim().slice(0, 24)}`,
              transform: getComputedStyle(element).transform,
              animations: element.getAnimations().length,
              hover: element.matches(':hover'),
              active: element.matches(':active'),
              focus: element.matches(':focus'),
            })),
          }))
          throw new Error(
            `The share menu moved: ${JSON.stringify({ phase, before, now, ...state })}`,
          )
        }
        const buttons = page.locator('.share-menu [data-viewer-copy]:visible')
        expect(await buttons.count()).toBe(3)
        for (let index = 0; index < 3; index++) {
          const button = buttons.nth(index)
          await scrolledTo(button)
          await button.hover()
          await page.mouse.down()
          // Force a style read under :active, then let any press transition
          // finish while the mouse is still down.
          await button.evaluate(async (row) => {
            row.getBoundingClientRect()
            await Promise.all(
              row.getAnimations().map((animation) => animation.finished),
            )
          })
          const pressed = await measure()
          await page.mouse.up()
          const released = await measure()
          await expectStill('pressed', pressed)
          await expectStill('released', released)
          await expect
            .poll(() => page.locator('#share-status').textContent())
            .not.toBe('')
          await expectStill('copied', await measure())
          // The pressed button keeps no frame of its own while it says so:
          // a press with the mouse leaves no outline, as only the keyboard
          // draws one.
          expect(
            await buttons
              .nth(index)
              .evaluate((button) => [
                getComputedStyle(button).outlineStyle,
                button.matches(':focus-visible'),
              ]),
          ).toEqual(['none', false])
          await page.mouse.move(0, 0)
          await expectStill('pointer left', await measure())
          await expectStill(
            'animations finished',
            await measureAfterAnimations(),
          )
        }
      },
    )
  },
  30000,
)

test('F03-AC75: Given a touch screen, When a copy button in the share menu is tapped, Then it says it copied and keeps no outline', async () => {
  await menuDeck()
  await withContext(
    {
      viewport: { width: 375, height: 800 },
      hasTouch: true,
    },
    async (context) => {
      await acceptCopies(context)
      const page = await context.newPage()
      await page.goto(`${TEST_ORIGIN}/@owner/menu/2?lang=en`)
      await page.locator('details.share-menu > summary').tap()
      await page.locator('[data-share-page]').waitFor()
      const button = page.locator('.share-menu [data-viewer-copy="share-url"]')
      await button.tap()
      await expect
        .poll(() => page.locator('#share-status').textContent())
        .toBe('Copied')
      expect(
        await button.evaluate((one) => [
          getComputedStyle(one).outlineStyle,
          one.matches(':focus-visible'),
        ]),
      ).toEqual(['none', false])
    },
  )
}, 20000)

test('Given a browser that refuses the clipboard, When the reader presses “copy link” in the share menu, Then the share URL shows selected in the menu, ready to copy by hand', async () => {
  await withContext({ locale: 'ja-JP' }, async (context) => {
    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: () => Promise.reject(new Error('refused')) },
      })
    })
    const page = await context.newPage()
    await page.goto(`${TEST_ORIGIN}/@owner/talk`)
    const menu = page.locator('details.share-menu')
    await menu.locator('summary').click()
    const url = menu.locator('input#share-url')
    expect(await url.isVisible()).toBe(true)
    expect(await url.getAttribute('aria-label')).toBe('共有 URL')

    const copy = menu.getByRole('button', { name: 'URL をコピー', exact: true })
    await scrolledTo(copy)
    await copy.click()

    await expect
      .poll(() =>
        url.evaluate((input: HTMLInputElement) => [
          input === document.activeElement,
          input.selectionStart,
          input.selectionEnd === input.value.length,
          input.value,
        ]),
      )
      .toEqual([true, 0, true, `${TEST_ORIGIN}/@owner/talk`])
    // Nothing claims a copy that did not happen.
    expect(
      await menu.getByText('コピーしました').filter({ visible: true }).count(),
    ).toBe(0)
    expect(
      await menu.evaluate((details: HTMLDetailsElement) => details.open),
    ).toBe(true)
  })
}, 20000)

test.each(['share-menu', 'more-menu'])(
  'Given the %s is open, When the reader presses inside the slides, Then the menu closes although the press never reaches the viewer',
  async (name) => {
    await withContext({ locale: 'ja-JP' }, async (context) => {
      const page = await context.newPage()
      await page.goto(`${TEST_ORIGIN}/@owner/talk`)
      const frame = page.frameLocator('iframe#deck')
      await expect
        .poll(() => frame.locator('#module').textContent())
        .toBe('module ok')
      const menu = page.locator(`details.${name}`)
      const summary = menu.locator('summary')
      await summary.click()
      await expect
        .poll(() => summary.getAttribute('aria-expanded'))
        .toBe('true')
      // Leaving the window for another does not close an open menu. This
      // comes before the press: Playwright's Firefox keeps the frame as the
      // active element once it was pressed.
      await page.evaluate(async () => {
        window.dispatchEvent(new Event('blur'))
        // The page decides in a later task, which has run by now.
        await new Promise((resolve) => setTimeout(resolve, 50))
      })
      expect(await summary.getAttribute('aria-expanded')).toBe('true')

      await frame.locator('#module').click()
      // Playwright's Firefox keeps every page focused and fires no blur when
      // the focus moves into the frame, although Firefox itself fires one.
      // The press above still made the frame the active element; only the
      // event is sent here.
      if (engineName === 'firefox')
        await page.evaluate(() => window.dispatchEvent(new Event('blur')))

      await expect
        .poll(() => summary.getAttribute('aria-expanded'))
        .toBe('false')
      expect(await menu.locator('.menu-items').isVisible()).toBe(false)
    })
  },
  20000,
)

const SHARED_TITLE = 'Sharing "slides" & more'
let sharedSeeded: Promise<void> | null = null
/** Public slides that tell their page, under a title that needs escaping. */
const seedShared = () =>
  (sharedSeeded ??= (async () => {
    const id = await seedPublic(db, 'shared', 6, SHARED_TITLE)
    await putFiles(id, {
      'index.html': [
        'text/html; charset=utf-8',
        `<!doctype html><script src="/_preview/pages.js"></script>
        <h1 id="title">Shared</h1>`,
      ],
    })
  })())

/**
 * What the page last copied. Chromium is given the real clipboard; the
 * other engines grant no way to read it, so there the write is recorded.
 */
async function clipboardOf(context: BrowserContext) {
  if (engineName === 'chromium') {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
      origin: TEST_ORIGIN,
    })
    return (page: Page) => page.evaluate(() => navigator.clipboard.readText())
  }
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          ;(window as unknown as { copied: string }).copied = text
        },
      },
    })
  })
  return (page: Page) =>
    page.evaluate(() => (window as unknown as { copied?: string }).copied ?? '')
}

test.each(['ja', 'en'] as const)(
  'F03-AC12: Given scripts are disabled in %s, opening a native menu exposes its links and expanded state',
  async (lang) => {
    await withContext(
      {
        locale: lang,
        javaScriptEnabled: false,
        viewport: { width: 375, height: 800 },
      },
      async (context) => {
        const page = await context.newPage()
        await page.goto(`${TEST_ORIGIN}/@owner/talk?lang=${lang}`)
        for (const name of ['share-menu', 'more-menu']) {
          const menu = page.locator(`details.${name}`)
          const summary = menu.locator('summary')
          await summary.focus()
          await page.keyboard.press('Enter')
          expect(await menu.locator('.menu-items').isVisible()).toBe(true)
          expect(await summary.getAttribute('aria-expanded')).toBeNull()
        }
      },
    )
  },
)

test('Given a previously served document without a menu component, its existing menus still dismiss and return focus', async () => {
  await withContext({ locale: 'ja' }, async (context) => {
    const page = await context.newPage()
    await page.route('**/legacy-menu-document', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<script defer src="/share.js"></script><img data-cover src="/missing-cover.png" alt=""><details data-menu><summary>Menu</summary><a href="/help">Help</a></details>',
      }),
    )
    await page.goto(`${TEST_ORIGIN}/legacy-menu-document`)
    await page.locator('img[data-cover][hidden]').waitFor({ state: 'attached' })
    const summary = page.locator('summary')
    await summary.click()
    await expect.poll(() => summary.getAttribute('aria-expanded')).toBe('true')
    await page.keyboard.press('Tab')
    await page.keyboard.press('Escape')
    await expect.poll(() => summary.getAttribute('aria-expanded')).toBe('false')
    expect(
      await summary.evaluate((node) => node === document.activeElement),
    ).toBe(true)
  })
})

test('F03-AC12: Given the viewer, When the reader presses “share”, Then the menu opens, and pressing it again, pressing outside it, or Escape each close it, by keyboard as well', async () => {
  await withContext({ locale: 'ja-JP' }, async (context) => {
    const page = await context.newPage()
    await page.goto(`${TEST_ORIGIN}/@owner/talk`)
    const menu = page.locator('details.share-menu')
    const summary = menu.locator('summary')
    const items = menu.locator('.menu-items')
    const state = async () => [
      await summary.getAttribute('aria-expanded'),
      await items.isVisible(),
    ]
    expect(
      await menu.evaluate((details) => (details as HTMLDetailsElement).open),
    ).toBe(false)
    expect(await items.isVisible()).toBe(false)
    expect([null, 'false']).toContain(
      await summary.getAttribute('aria-expanded'),
    )

    await summary.click()
    await expect.poll(state).toEqual(['true', true])
    await summary.click()
    await expect.poll(state).toEqual(['false', false])

    await summary.click()
    await expect.poll(state).toEqual(['true', true])
    await page.locator('.viewer-title h1').click()
    await expect.poll(state).toEqual(['false', false])

    // With the keyboard alone: Enter opens, Tab reaches the first action,
    // and Escape closes and hands the focus back to the button.
    await summary.focus()
    await page.keyboard.press('Enter')
    await expect.poll(state).toEqual(['true', true])
    // WebKit, like Safari, moves to buttons and links with Option+Tab.
    const tab = engineName === 'webkit' ? 'Alt+Tab' : 'Tab'
    await page.keyboard.press(tab)
    await page.keyboard.press(tab)
    expect(
      await page.evaluate(() =>
        (document.activeElement as HTMLElement | null)?.innerText.trim(),
      ),
    ).toBe('URL をコピー')
    await page.keyboard.press('Escape')
    await expect.poll(state).toEqual(['false', false])
    expect(
      await summary.evaluate((element) => element === document.activeElement),
    ).toBe(true)
  })
}, 20000)

test('F03-AC13, F03-AC14, F03-AC18: Given a reader on page 3 of slides that tell their page, When they copy the link and then the link to this page, Then the clipboard holds the share URL without a page, then /@handle/slug/3, and each copy is said in the button and in a status line', async () => {
  await seedShared()
  await withContext({ locale: 'ja-JP' }, async (context) => {
    const copied = await clipboardOf(context)
    const page = await context.newPage()
    await page.goto(`${TEST_ORIGIN}/@owner/shared/3`)
    const menu = page.locator('details.share-menu')
    await menu.locator('summary').click()
    const copyPage = menu.locator('button[data-share-page]')
    await expect.poll(() => copyPage.isVisible()).toBe(true)
    const status = menu.getByRole('status')
    expect(await status.textContent()).toBe('')

    const copy = menu.getByRole('button', { name: 'URL をコピー', exact: true })
    await scrolledTo(copy)
    await copy.click()
    await expect.poll(() => status.textContent()).toBe('コピーしました')
    expect(await copied(page)).toBe(`${TEST_ORIGIN}/@owner/shared`)
    // Said where the reader pressed, too.
    expect(
      (
        await menu.locator('button[data-viewer-copy="share-url"]').innerText()
      ).trim(),
    ).toBe('コピーしました')

    await copyPage.click()
    await expect.poll(() => copied(page)).toBe(`${TEST_ORIGIN}/@owner/shared/3`)
    expect((await copyPage.innerText()).trim()).toBe('コピーしました')
    expect(await status.textContent()).toBe('コピーしました')
    // Both go back, so the next copy is said and read out anew.
    await expect
      .poll(
        async () => [
          await status.textContent(),
          (await copyPage.innerText()).trim(),
        ],
        { timeout: 5000 },
      )
      .toEqual(['', 'いま見ているページの URL をコピー'])
  })
}, 30000)

test('F03-AC17, F25-AC1: Given the viewer of public slides, When the reader presses “copy embed code”, Then the clipboard holds the code oEmbed answers for the slides, and the copy is said', async () => {
  await seedShared()
  await withContext({ locale: 'ja-JP' }, async (context) => {
    const copied = await clipboardOf(context)
    const page = await context.newPage()
    await page.goto(`${TEST_ORIGIN}/@owner/shared/3`)
    const menu = page.locator('details.share-menu')
    await menu.locator('summary').click()
    const button = menu.getByRole('button', { name: '埋め込みコードをコピー' })
    // The code is not shown until the clipboard refuses it.
    expect(await menu.locator('#embed-code').isVisible()).toBe(false)

    await scrolledTo(button)
    await button.click()

    await expect
      .poll(() => menu.getByRole('status').textContent())
      .toBe('コピーしました')
    const share = `${TEST_ORIGIN}/@owner/shared`
    const answer = (await (
      await server.fetch(
        new Request(`${TEST_ORIGIN}/oembed?url=${encodeURIComponent(share)}`),
        env,
      )
    ).json()) as { html: string }
    expect(await copied(page)).toBe(answer.html)
    // Without a page number, whatever page the reader is on.
    expect(answer.html).toContain(`src="${TEST_ORIGIN}/embed/@owner/shared"`)
  })
}, 30000)

test('F03-AC197, F03-AC16: Given slides that tell no page, as a piece of HTML the page script cannot go into, opened at /3, When the reader opens the share menu, Then copying the page’s link is not offered and the posts carry the share URL without a page', async () => {
  await seedPage('untold', 8, '<h1 id="title">Untold</h1>')
  await withContext({ locale: 'ja-JP' }, async (context) => {
    const page = await context.newPage()
    await page.goto(`${TEST_ORIGIN}/@owner/untold/3`)
    const frame = page.frameLocator('iframe#deck')
    await expect
      .poll(() => frame.locator('#title').textContent())
      .toBe('Untold')
    const menu = page.locator('details.share-menu')
    await menu.locator('summary').click()
    await expect
      .poll(() =>
        menu.getByRole('button', { name: 'URL をコピー', exact: true }).count(),
      )
      .toBe(1)
    // Long enough for slides that tell their page to have told it.
    await new Promise((resolve) => setTimeout(resolve, 500))
    expect(await menu.locator('[data-share-page]').isVisible()).toBe(false)
    expect(await menu.locator('#viewer-page-url').isVisible()).toBe(false)
    expect(await menu.locator('#share-url').inputValue()).toBe(
      `${TEST_ORIGIN}/@owner/untold`,
    )
    for (const name of ['X に投稿', 'Bluesky に投稿']) {
      const href = await menu.getByRole('link', { name }).getAttribute('href')
      const sent = [...new URL(href ?? '').searchParams.values()].join(' ')
      expect(sent).toContain(`${TEST_ORIGIN}/@owner/untold`)
      expect(sent).not.toContain('/untold/3')
    }
  })
}, 20000)

test('F03-AC143: Given slides whose author wrote no page script, opened at /3, When the reader opens the share menu, Then copying the page’s link is offered for page 3', async () => {
  await withContext({ locale: 'ja-JP' }, async (context) => {
    const page = await context.newPage()
    await page.goto(`${TEST_ORIGIN}/@owner/talk/3`)
    const menu = page.locator('details.share-menu')
    await menu.locator('summary').click()
    await expect
      .poll(() => menu.locator('button[data-share-page]').isVisible())
      .toBe(true)
    expect(await menu.locator('#viewer-page-url').inputValue()).toBe(
      `${TEST_ORIGIN}/@owner/talk/3`,
    )
  })
}, 20000)

test.each([
  ['X に投稿', 'https://x.com/intent/post', 'url'],
  ['Bluesky に投稿', 'https://bsky.app/intent/compose', 'text'],
])(
  'F03-AC16: Given a reader on page 3, When they press “%s”, Then a new tab asks %s for a post with the title and the URL of page 3, and the viewer stays',
  async (name, compose, urlIn) => {
    await seedShared()
    await withContext({ locale: 'ja-JP' }, async (context, observed) => {
      const page = await context.newPage()
      await page.goto(`${TEST_ORIGIN}/@owner/shared/3`)
      const menu = page.locator('details.share-menu')
      await menu.locator('summary').click()
      await expect
        .poll(() => menu.locator('button[data-share-page]').isVisible())
        .toBe(true)

      const opening = context.waitForEvent('page')
      await menu.getByRole('link', { name }).click()
      const opened = await opening

      const asked = () =>
        observed.requests.filter((url) => url.startsWith(compose))
      await expect.poll(() => asked().length).toBe(1)
      const sent = new URL(asked()[0] ?? '').searchParams
      const shared = `${TEST_ORIGIN}/@owner/shared/3`
      expect(sent.get('text')).toBe(
        urlIn === 'text' ? `${SHARED_TITLE} ${shared}` : SHARED_TITLE,
      )
      if (urlIn === 'url') expect(sent.get('url')).toBe(shared)
      // The post opens beside the viewer, which stays where it was.
      expect(opened).not.toBe(page)
      expect(context.pages()).toHaveLength(2)
      expect(new URL(page.url()).pathname).toBe('/@owner/shared/3')
    })
  },
  30000,
)

test.each([
  ['can hand a link to another app', true],
  ['cannot hand a link to another app', false],
])(
  'F03-AC19: Given a browser that %s, When the reader opens the share menu on page 3, Then “share with another app” is offered only where it works, and passes the title and the URL of page 3',
  async (_, able) => {
    await seedShared()
    await withContext({ locale: 'ja-JP' }, async (context) => {
      await context.addInitScript((can) => {
        const shared: unknown[] = []
        Object.defineProperty(window, 'shared', { value: shared })
        Object.defineProperty(navigator, 'share', {
          configurable: true,
          value: can
            ? async (data: unknown) => void shared.push(data)
            : undefined,
        })
      }, able)
      const page = await context.newPage()
      await page.goto(`${TEST_ORIGIN}/@owner/shared/3`)
      const menu = page.locator('details.share-menu')
      await menu.locator('summary').click()
      await expect
        .poll(() => menu.locator('button[data-share-page]').isVisible())
        .toBe(true)
      const other = menu.locator('button[data-viewer-native-share]')
      expect(await other.isVisible()).toBe(able)
      if (!able) return
      expect((await other.textContent())?.trim()).toBe('ほかのアプリで共有')

      await other.click()

      expect(
        await page.evaluate(
          () => (window as unknown as { shared: unknown[] }).shared,
        ),
      ).toEqual([
        { title: SHARED_TITLE, url: `${TEST_ORIGIN}/@owner/shared/3` },
      ])
    })
  },
  20000,
)

test('Given a menu is open, When the window loses focus before the frame becomes the active element, Then the menu closes', async () => {
  await withContext({ locale: 'ja-JP' }, async (context) => {
    const page = await context.newPage()
    await page.goto(`${TEST_ORIGIN}/@owner/talk`)
    const summary = page.locator('details.share-menu summary')
    await summary.click()
    await expect.poll(() => summary.getAttribute('aria-expanded')).toBe('true')

    // Firefox's order for a press inside the slides: the blur comes first,
    // and the frame is the active element only afterwards.
    await page.evaluate(() => {
      window.dispatchEvent(new Event('blur'))
      document.querySelector<HTMLIFrameElement>('iframe#deck')?.focus()
    })

    await expect.poll(() => summary.getAttribute('aria-expanded')).toBe('false')
  })
}, 20000)

let linkedSeeded: Promise<void> | undefined
const linkedDeck = () => (linkedSeeded ??= seedLinkedDeck())
async function seedLinkedDeck() {
  await seedPage('linked', 6, '<p>slides</p>')
  for (let n = 1; n <= 10; n++)
    await addLink(db, {
      deckId: 'linked',
      ownerUserId: OWNER_ID,
      link: {
        kind: (['video', 'article', 'other'] as const)[n % 3] ?? 'other',
        url: `https://a-rather-long-host-name-number-${n}.example.com/`,
        title: `${'A very long title of a recording '.repeat(3)}${n}`.slice(
          0,
          100,
        ),
      },
      now: 1,
    })
}

test.each(['ja', 'en'])(
  'F27-AC20: Given a deck with ten links of long titles, When the %s viewer opens at 375 px, Then the links wrap onto more lines and nothing runs past the screen',
  async (lang) => {
    await linkedDeck()
    await withContext(
      { viewport: { width: 375, height: 800 } },
      async (context) => {
        const page = await context.newPage()
        await page.goto(`${TEST_ORIGIN}/@owner/linked?lang=${lang}`)
        const links = page.locator('.related-link')
        expect(await links.count()).toBe(10)
        const boxes = await links.evaluateAll((elements) =>
          elements.map((element) => {
            const box = element.getBoundingClientRect()
            return { right: box.right, left: box.left, height: box.height }
          }),
        )
        for (const box of boxes) {
          expect(box.left).toBeGreaterThanOrEqual(0)
          expect(box.right).toBeLessThanOrEqual(375)
          expect(box.height).toBeGreaterThanOrEqual(44)
        }
        // One link to a line is wrapping too: they do not sit side by side.
        expect(new Set(boxes.map((box) => Math.round(box.left))).size).toBe(1)
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth - window.innerWidth,
          ),
        ).toBeLessThanOrEqual(0)
      },
    )
  },
  30000,
)

test('F03-AC13 F03-AC17: if an old copy is refused after a newer copy, it cannot reveal or focus the old field', async () => {
  await seedShared()
  await withContext({ locale: 'ja-JP' }, async (context) => {
    await context.addInitScript(() => {
      let first = true
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: () => {
            if (!first) return Promise.resolve()
            first = false
            return new Promise<void>((_, reject) => {
              ;(window as unknown as { refuse(): void }).refuse = () =>
                reject(Error('clipboard refused'))
            })
          },
        },
      })
    })
    const page = await context.newPage()
    await page.goto(TEST_ORIGIN + '/@owner/shared/3')
    const menu = page.locator('details.share-menu')
    await menu.locator('summary').click()
    await scrolledTo(menu.locator('[data-viewer-copy="embed-code"]'))
    await menu.locator('[data-viewer-copy="embed-code"]').click()
    await menu.locator('[data-viewer-copy="share-url"]').click()
    await page.evaluate(() =>
      (window as unknown as { refuse(): void }).refuse(),
    )
    expect(await menu.locator('#embed-code').isVisible()).toBe(false)
    expect(await menu.locator('[role="status"]').textContent()).toBe(
      'コピーしました',
    )
  })
})

test('F03-AC13 F03-AC16: without JavaScript the share URL and ordinary post links remain usable', async () => {
  await seedShared()
  await withContext(
    { locale: 'en-US', javaScriptEnabled: false },
    async (context) => {
      const page = await context.newPage()
      await page.goto(TEST_ORIGIN + '/@owner/shared?lang=en')
      const menu = page.locator('details.share-menu')
      await menu.locator('summary').click()
      expect(await menu.locator('#share-url').inputValue()).toBe(
        TEST_ORIGIN + '/@owner/shared',
      )
      const post = menu.getByRole('link', { name: 'Post to X' })
      expect(
        new URL((await post.getAttribute('href'))!).searchParams.get('url'),
      ).toBe(TEST_ORIGIN + '/@owner/shared')
      expect(await post.getAttribute('target')).toBe('_blank')
      expect(await menu.locator('[data-share-page]').isVisible()).toBe(false)
    },
  )
})

test('F03-AC14: a verified page reported before hydration remains shareable even when the frame reports only once', async () => {
  await seedShared()
  await withContext({}, async (context) => {
    const page = await context.newPage()
    const loading = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    await page.route(
      /\/components\/assets\/components\/Viewer(?:DeckFrame|ShareMenu)[^/]*\.js$/,
      async (route) => {
        loading.resolve()
        await release.promise
        await route.fallback()
      },
    )
    await page.route('https://*.content.example/**', async (route) => {
      if (route.request().resourceType() === 'document') {
        await route.fulfill({
          contentType: 'text/html',
          body: '<h1>Slides without a repeat notification</h1>',
        })
      } else await route.fallback()
    })
    try {
      await page.goto(TEST_ORIGIN + '/@owner/shared', { waitUntil: 'commit' })
      await loading.promise
      const child = page.frameLocator('iframe#deck').getByRole('heading')
      await child.waitFor()
      await page.waitForFunction(() => 'slidePage' in window)
      await child.evaluate(
        (_, origin) =>
          parent.postMessage({ type: 'slide:page', page: 4 }, origin),
        TEST_ORIGIN,
      )
      const menu = page.locator('details.share-menu')
      await expect
        .poll(() => page.locator('iframe#deck').getAttribute('data-early-page'))
        .toBe('4')
      expect(
        await page.locator('.viewer').getAttribute('data-current-slide'),
      ).toBeNull()
      release.resolve()
      await menu.locator('summary').click()
      await expect
        .poll(() => menu.locator('button[data-share-page]').isVisible())
        .toBe(true)
      expect(await menu.locator('#viewer-page-url').inputValue()).toBe(
        TEST_ORIGIN + '/@owner/shared/4',
      )
    } finally {
      release.resolve()
    }
  })
}, 20000)

// The model is a stand-in; these tests do not show that Workers AI works.
async function translationReader(
  slug: string,
  title = slug,
  heading = '一ページ目',
  secondHeading = '二ページ目',
) {
  await seedPage(
    slug,
    1,
    `<!doctype html><html lang="ja"><head><meta charset="utf-8">
    <script src="/_preview/pages.js"></script>
    <style>
      svg:nth-of-type(2), body:has(section[id="2"]:target) svg:first-of-type { display: none }
      body:has(section[id="2"]:target) svg:nth-of-type(2) { display: block }
    </style></head><body>
    <svg data-marpit-svg="" viewBox="0 0 640 360"><foreignObject width="640" height="360"><section id="1"><h1>${heading}</h1></section></foreignObject></svg>
    <svg data-marpit-svg="" viewBox="0 0 640 360"><foreignObject width="640" height="360"><section id="2"><h1>${secondHeading}</h1></section></foreignObject></svg>
    <button onclick="location.hash = '#2'">次へ</button></body></html>`,
    title,
  )
  const run = vi.fn(
    async (_model: string, input: { messages: readonly ChatMessage[] }) => {
      const { pages } = readModelInput(input.messages)
      const content = modelLines(pages, 'ja', (text) => '<b>EN</b> ' + text)
      return { choices: [{ message: { content } }] }
    },
  )
  const environment = {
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
  return { run, environment }
}

test('F50-AC7 F50-AC277 F50-AC278 F50-AC284 F50-AC24: Given public Japanese slides and an English reader, When they read a page and then ask for the original language, Then the page shows the translation as text with an English translation mark, and afterwards every page stays in Japanese', async () => {
  const { run, environment } = await translationReader('translated')
  await withContext({ serving: { environment } }, async (context) => {
    await context.clearCookies()
    const page = await context.newPage()
    await page.goto(`${TEST_ORIGIN}/@owner/translated?lang=en`)
    const frame = page.frameLocator('iframe#deck')
    const first = frame.locator('section[id="1"] h1')
    const mark = translationMark(page)
    await expect.poll(() => first.textContent()).toBe('<b>EN</b> 一ページ目')
    expect(await first.locator('*').count()).toBe(0)
    await expectMark(page, 'on')
    // The first translation in a browser is told in words that are seen, until they go.
    const isSeen = async () => (await rectOf(mark.status)).height > 1
    expect(await isSeen()).toBe(true)
    // They are clear of the title, in the smallest window too.
    const size = page.viewportSize()!
    await page.setViewportSize({ width: 320, height: 480 })
    const words = await rectOf(mark.status)
    const heading = await rectOf(page.locator('.viewer-title'))
    expect(words.y + words.height).toBeLessThanOrEqual(heading.y)
    await page.setViewportSize(size)
    const told = await mark.status.evaluate((words) =>
      words.getAnimations().map((animation) => {
        animation.finish()
        return animation.effect!.getComputedTiming().endTime
      }),
    )
    expect(told).toEqual([3400])
    await expect.poll(isSeen).toBe(false)
    await expectMark(page, 'on')
    await page.reload()
    await expectMark(page, 'on')
    expect(await isSeen()).toBe(false)
    await mark.button.click()
    await expect.poll(() => first.textContent()).toBe('一ページ目')
    await expectMark(page, 'off')
    // The line through the mark is seen in the reader's own colours too.
    await page.emulateMedia({ forcedColors: 'active' })
    const [line, ground] = await mark.button.evaluate((button) => [
      getComputedStyle(button, '::after').backgroundColor,
      getComputedStyle(document.body).backgroundColor,
    ])
    expect(line).not.toBe(ground)
    await page.emulateMedia({ forcedColors: 'none' })

    // The next page may have been translated ahead before the original was asked
    // for (F50-AC60); from then on, nothing more is asked for.
    const asked = run.mock.calls.length
    expect(asked).toBeGreaterThanOrEqual(1)
    await frame.getByRole('button', { name: '次へ' }).click()
    const second = frame.locator('section[id="2"] h1')
    await second.waitFor({ state: 'visible' })
    await page.waitForURL(`${TEST_ORIGIN}/@owner/translated/2?lang=en`)
    expect(await second.textContent()).toBe('二ページ目')
    await expectMark(page, 'off')
    expect(run).toHaveBeenCalledTimes(asked)
  })
}, 30000)

test('F50-AC40: Given a translated page and an English reader, When they go fullscreen, turn the page and leave fullscreen, Then the label shows over the slide on translated pages while fullscreen only', async () => {
  const { environment } = await translationReader('translated-full')
  await withContext({ serving: { environment } }, async (context) => {
    await context.clearCookies()
    const page = await context.newPage()
    await page.goto(`${TEST_ORIGIN}/@owner/translated-full?lang=en`)
    const frame = page.frameLocator('iframe#deck')
    const label = frame.locator('[data-slide-translation-label]')
    await expect
      .poll(() => frame.locator('section[id="1"] h1').textContent())
      .toBe('<b>EN</b> 一ページ目')
    // The notice above the slides carries the sentence; the slides themselves do not yet.
    expect(await label.count()).toBe(0)

    await page.getByRole('button', { name: 'Full screen' }).click()
    await label.waitFor({ state: 'visible' })
    expect(await label.textContent()).toBe('Auto-translated from Japanese')

    // A pointer click on a frame in the browser's fullscreen misses in the test driver.
    await frame.getByRole('button', { name: '次へ' }).dispatchEvent('click')
    await expect
      .poll(() => frame.locator('section[id="2"] h1').textContent())
      .toBe('<b>EN</b> 二ページ目')
    await label.waitFor({ state: 'visible' })

    await page.evaluate(async () => {
      if (document.fullscreenElement) await document.exitFullscreen()
      else
        document
          .querySelector<HTMLElement>('[data-viewer-fullscreen-exit]')
          ?.click()
    })
    await expect.poll(() => label.count()).toBe(0)
  })
}, 30000)

test('F50-AC41: Given a translated page in the phone fullscreen, When the reader chooses Show original in the top-right menu, Then every page shows its own language and the label goes while the fullscreen stays', async () => {
  const { environment } = await translationReader('translated-phone')
  await withContext(
    { viewport: { width: 390, height: 844 }, serving: { environment } },
    async (context) => {
      await context.clearCookies()
      const page = await context.newPage()
      await page.goto(`${TEST_ORIGIN}/@owner/translated-phone?lang=en`)
      const frame = page.frameLocator('iframe#deck')
      const first = frame.locator('section[id="1"] h1')
      await expect.poll(() => first.textContent()).toBe('<b>EN</b> 一ページ目')
      await page.locator('.viewer-vertical-trigger').click()
      await page.locator('.reading-header .reading-switch').click()
      const screen = page.locator('.fullscreen-screen')
      const label = frame.locator('[data-slide-translation-label]')
      await label.waitFor({ state: 'visible' })

      await screen.locator('.fullscreen-menu-button').click()
      const original = screen.getByRole('menuitem', {
        name: 'Show original',
        exact: true,
      })
      await original.click()
      await expect.poll(() => first.textContent()).toBe('一ページ目')
      await expect.poll(() => label.count()).toBe(0)
      expect(await screen.getAttribute('data-menu')).toBe('closed')
      expect(await screen.isVisible()).toBe(true)
      await screen.locator('.fullscreen-menu-button').click()
      await expect.poll(() => screen.getAttribute('data-menu')).toBe('open')
      expect(await original.count()).toBe(0)
    },
  )
}, 30000)

// Makes the stand-in model wait until told to go on, so that a test can look at
// the page while a translation is awaited.
function gateModel<Args extends unknown[], Result>(
  run: Mock<(...args: Args) => Promise<Result>>,
) {
  const original = run.getMockImplementation()
  if (!original) throw new Error('Missing model stand-in')
  let release = () => {}
  let gate = Promise.resolve()
  let passes = Number.POSITIVE_INFINITY
  run.mockImplementation(async (...args: Args) => {
    if (passes > 0) passes--
    else await gate
    return original(...args)
  })
  return {
    /** Holds the calls after the first `after` ones until `open()`. */
    close(after = 0) {
      passes = after
      gate = new Promise<void>((resolve) => (release = resolve))
    },
    open: () => release(),
  }
}

const rectOf = (locator: Locator) =>
  locator.evaluate((element) => {
    const { x, y, width, height } = element.getBoundingClientRect()
    return { x, y, width, height }
  })

test.each([
  ['wide', { width: 1100, height: 900 }],
  ['phone', { width: 390, height: 844 }],
])(
  'F50-AC277 F50-AC278 F50-AC279 F50-AC280 F50-AC281: Given a %s viewer, When translation arrives after a delay, Then the reserved mark announces progress, toggles without moving the layout or losing focus and keeps the choice across pages',
  async (_screen, viewport) => {
    const slug = `quiet-line-${viewport.width}`
    const heading = `静かな行${viewport.width}`
    const { run, environment } = await translationReader(
      slug,
      `Quiet line ${viewport.width}`,
      heading,
      '二ページ目',
    )
    // The English title stays fixed. Reserve the mark from the description
    // and share the first slide's gated request with it.
    await db
      .prepare('UPDATE deployments SET description = ? WHERE deck_id = ?')
      .bind(heading, slug)
      .run()
    const model = gateModel(run)
    model.close()
    await withContext(
      { viewport, serving: { environment } },
      async (context) => {
        await context.clearCookies()
        const page = await context.newPage()
        // A wait is told of once it has lasted. The time is ours, so that a slow
        // runner still finds the mark as it was before that.
        await page.clock.install({ time: 0 })
        await page.clock.pauseAt(new Date(60_000))
        await page.goto(`${TEST_ORIGIN}/@owner/${slug}?lang=en`)
        const mark = translationMark(page)
        await mark.root.waitFor({ state: 'attached' })
        expect(await mark.button.getAttribute('hidden')).toBeNull()
        // Who hears the page has the place of the notice, before there is one.
        expect(await mark.root.getByRole('status').count()).toBe(1)
        expect(await mark.root.getAttribute('data-idle')).toBe('')
        expect(await mark.button.isVisible()).toBe(false)
        expect(await mark.button.isDisabled()).toBe(true)
        expect(await mark.status.textContent()).toBe('')
        const parts = async () => ({
          mark: await rectOf(mark.root),
          label: await rectOf(page.locator('.viewer-page-controls')),
          title: await rectOf(page.locator('.viewer-title')),
          stage: await rectOf(page.locator('.stage')),
          deck: await rectOf(page.locator('iframe#deck')),
          bar: await rectOf(page.locator('[data-viewer-page-nav]')),
          note: await rectOf(page.locator('.viewer-note')),
        })
        const before = await parts()
        expect(before.mark).toMatchObject({ width: 44, height: 44 })
        await page.clock.runFor(599)
        expect(await mark.status.textContent()).toBe('')
        expect(await mark.button.isVisible()).toBe(false)
        await expect
          .poll(async () => {
            await page.clock.runFor(100)
            return mark.status.textContent()
          })
          .toBe('Translating…')
        await page.clock.resume()
        expect(await mark.root.getAttribute('data-waiting')).toBe('')
        // Without motion it stands still, pale but not too pale to be seen.
        await page.emulateMedia({ reducedMotion: 'reduce' })
        expect(
          await mark.button.evaluate((button) =>
            [button, button.querySelector('svg')!].map(
              (part) => getComputedStyle(part).opacity,
            ),
          ),
        ).toEqual(['1', '0.6'])
        await page.emulateMedia({ reducedMotion: null })
        expect(await mark.button.isVisible()).toBe(true)
        expect(await parts()).toEqual(before)

        model.open()
        const first = page
          .frameLocator('iframe#deck')
          .locator('section[id="1"] h1')
        await expect
          .poll(() => first.textContent())
          .toBe('<b>EN</b> ' + heading)
        await expectMark(page, 'on')
        expect(await mark.root.getAttribute('data-waiting')).toBeNull()
        expect(await parts()).toEqual(before)

        await mark.button.press('Space')
        await expect.poll(() => first.textContent()).toBe(heading)
        await expectMark(page, 'off')
        expect(
          await mark.button.evaluate((el) => el === document.activeElement),
        ).toBe(true)
        expect(await parts()).toEqual(before)
        await page.keyboard.press('Space')
        await expect
          .poll(() => first.textContent())
          .toBe('<b>EN</b> ' + heading)
        await expectMark(page, 'on')
        expect(
          await mark.button.evaluate((el) => el === document.activeElement),
        ).toBe(true)
        expect(await parts()).toEqual(before)

        for (const size of [
          viewport,
          { width: viewport.width > 760 ? 761 : 320, height: 640 },
        ]) {
          await page.setViewportSize(size)
          const next =
            size.width > 760
              ? page.getByRole('button', { name: /full\s?screen/i })
              : page.locator('.viewer-vertical-trigger')
          const box = await rectOf(mark.button)
          const adjacent = await rectOf(next)
          expect(box).toMatchObject({ width: 44, height: 44 })
          expect(box.x).toBeGreaterThanOrEqual(0)
          expect(box.y).toBeGreaterThanOrEqual(0)
          expect(box.x + box.width).toBeLessThanOrEqual(size.width)
          expect(box.y + box.height).toBeLessThanOrEqual(size.height)
          expect(box.y + 22).toBeCloseTo(adjacent.y + adjacent.height / 2, 0)
          const gap = adjacent.x - box.x - box.width
          expect(gap).toBeGreaterThanOrEqual(0)
          expect(gap).toBeLessThan(44)
          expect(await mark.button.locator('svg').isVisible()).toBe(true)
        }

        await page.setViewportSize(viewport)
        const frame = page.frameLocator('iframe#deck')
        if (_screen === 'phone') {
          await mark.button.press('Space')
          await expect.poll(() => first.textContent()).toBe(heading)
        }
        await frame.getByRole('button', { name: '次へ' }).click()
        const second = frame.locator('section[id="2"] h1')
        await second.waitFor()
        if (_screen === 'phone') {
          expect(await second.textContent()).toBe('二ページ目')
          await expectMark(page, 'off')
        } else {
          await expect
            .poll(() => second.textContent())
            .toBe('<b>EN</b> 二ページ目')
          await expectMark(page, 'on')
        }
      },
    )
  },
  30000,
)

test('F50-AC279: Given an English reader and slides that need no translation, When the page is read, Then the mark takes no room', async () => {
  const { environment } = await translationReader('quiet-none', 'Talk', '1234')
  await withContext({ serving: { environment } }, async (context) => {
    await context.clearCookies()
    const page = await context.newPage()
    await page.goto(`${TEST_ORIGIN}/@owner/quiet-none?lang=en`)
    const { root: part, button } = translationMark(page)
    await expect.poll(() => button.getAttribute('hidden')).not.toBeNull()
    expect(await button.isHidden()).toBe(true)
    expect(await part.getByRole('status').count()).toBe(1)
    expect(await part.evaluate((el) => el.getBoundingClientRect().width)).toBe(
      0,
    )
  })
}, 30000)

// Reports, frame by frame, the original text of the second page, as long as it
// can be seen (text in a colour that is not see-through).
const WATCH_ORIGINAL_SHOWN = (_body: Element, original: string) => {
  const seen: string[] = []
  Object.assign(window, { originalSeen: seen })
  const look = () => {
    const heading = document.querySelector('section[id="2"] h1')
    if (
      heading &&
      location.hash === '#2' &&
      heading.textContent === original &&
      getComputedStyle(heading).color !== 'rgba(0, 0, 0, 0)'
    )
      seen.push(heading.textContent ?? '')
    requestAnimationFrame(look)
  }
  requestAnimationFrame(look)
}

// CI selects this file by name for Firefox and WebKit.
testViewerStream(translationReader, WATCH_ORIGINAL_SHOWN, (environment, use) =>
  withContext(
    { serving: { environment }, viewport: { width: 1280, height: 960 } },
    use,
  ),
)

test('F50-AC35 F50-AC36: Given a translated first page, When the reader turns to a page whose translation is still awaited, Then the original of that page is never seen, the frame and the mark stay where they are, and the page then appears at once', async () => {
  const { run, environment } = await translationReader(
    'quiet-turn',
    'Quiet turn',
    '静かな一ページ目',
    '静かな二ページ目',
  )
  const model = gateModel(run)
  // The first page is translated at once; the page after it is translated ahead
  // (F50-AC60), and that call is still on its way when the reader turns to it.
  model.close(1)
  await withContext({ serving: { environment } }, async (context) => {
    await context.clearCookies()
    const page = await context.newPage()
    await page.goto(`${TEST_ORIGIN}/@owner/quiet-turn?lang=en`)
    const frame = page.frameLocator('iframe#deck')
    const deck = page.locator('iframe#deck')
    const mark = translationMark(page)
    await expect
      .poll(() => frame.locator('section[id="1"] h1').textContent())
      .toBe('<b>EN</b> 静かな一ページ目')
    await expectMark(page, 'on')
    // The first page faded in; no page after it does.
    expect(await deck.getAttribute('data-translation-turned')).toBeNull()
    const parts = async () => ({
      deck: await rectOf(deck),
      mark: await rectOf(mark.root),
      label: await rectOf(page.locator('.viewer-page-controls')),
      title: await rectOf(page.locator('.viewer-title')),
      stage: await rectOf(page.locator('.stage')),
    })
    const before = await parts()
    await frame
      .locator('body')
      .evaluate(WATCH_ORIGINAL_SHOWN, '静かな二ページ目')
    await frame.getByRole('button', { name: '次へ' }).click()
    const second = frame.locator('section[id="2"] h1')
    await second.waitFor({ state: 'visible' })
    await page.waitForURL(`${TEST_ORIGIN}/@owner/quiet-turn/2?lang=en`)
    await expect.poll(() => mark.status.textContent()).toBe('Translating…')
    expect(await mark.root.getAttribute('data-waiting')).toBe('')
    expect(await mark.button.isVisible()).toBe(true)
    expect(
      await second.evaluate((heading) => getComputedStyle(heading).color),
    ).toBe('rgba(0, 0, 0, 0)')
    expect(await parts()).toEqual(before)
    model.open()
    await expect
      .poll(() => second.textContent())
      .toBe('<b>EN</b> 静かな二ページ目')
    await expect
      .poll(() => deck.getAttribute('data-translation-turned'))
      .toBe('')
    expect(
      await frame
        .locator('body')
        .evaluate(
          () => (window as unknown as { originalSeen: string[] }).originalSeen,
        ),
    ).toEqual([])
    expect(
      await second.evaluate((heading) => getComputedStyle(heading).color),
    ).not.toBe('rgba(0, 0, 0, 0)')
    await expectMark(page, 'on')
    expect(await mark.root.getAttribute('data-waiting')).toBeNull()
    expect(await parts()).toEqual(before)
  })
}, 30000)

test('F50-AC35: Given a translated first page and a failed title translation, When the next page cannot be translated, Then the original page appears and the mark stays on without a waiting indicator', async () => {
  const firstHeading = '静かな解放ページ'
  const { run, environment } = await translationReader(
    'quiet-release',
    'しるしが残る発表',
    firstHeading,
    '静かな解放の二ページ目',
  )
  // Fail the title and the second page regardless of request order or prefetch.
  const translateFirst = run.getMockImplementation()
  if (!translateFirst) throw new Error('Missing model stand-in')
  run.mockImplementation(async (model, input) => {
    const { pages } = readModelInput(input.messages)
    const hasFirst = pages.some(({ texts }) =>
      texts.some((text) => text.includes(firstHeading)),
    )
    if (!hasFirst) throw new Error('down')
    return translateFirst(model, input)
  })
  await withContext({ serving: { environment } }, async (context) => {
    await context.clearCookies()
    const page = await context.newPage()
    await page.goto(`${TEST_ORIGIN}/@owner/quiet-release?lang=en`)
    const frame = page.frameLocator('iframe#deck')
    await expect
      .poll(() => frame.locator('section[id="1"] h1').textContent())
      .toBe('<b>EN</b> 静かな解放ページ')
    await frame.getByRole('button', { name: '次へ' }).click()
    const second = frame.locator('section[id="2"] h1')
    await expect
      .poll(() => second.evaluate((heading) => getComputedStyle(heading).color))
      .not.toBe('rgba(0, 0, 0, 0)')
    expect(await second.textContent()).toBe('静かな解放の二ページ目')
    const mark = translationMark(page)
    await expectMark(page, 'on')
    expect(await mark.root.getAttribute('data-waiting')).toBeNull()
  })
}, 30000)

// Records, in the viewer, when the frame is held, when the slides say a
// translation is on screen, and when the frame is let go.
const WATCH_HOLD = () => {
  const log: string[] = []
  Object.assign(window, { heldLog: log })
  let last: boolean | null = null
  const check = () => {
    const deck = document.querySelector('iframe#deck')
    if (!deck) return
    const now = deck.hasAttribute('data-translation-hold')
    if (now === last) return
    log.push(now ? 'held' : 'released')
    last = now
  }
  addEventListener('message', (event) => {
    if (event.data?.type === 'slide:translated') log.push('translated')
  })
  new MutationObserver(check).observe(document, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['data-translation-hold'],
  })
}
const heldLog = (page: Page) =>
  page.evaluate(() => (window as unknown as { heldLog: string[] }).heldLog)

test('F50-AC33: Given public Japanese slides and an English reader, When the page is opened, Then the frame is held from the first paint and let go only after the slides say the translation is on screen', async () => {
  const { environment } = await translationReader('hold-order', '日本語の発表')
  await withContext({ serving: { environment } }, async (context) => {
    await context.clearCookies()
    await context.addInitScript(WATCH_HOLD)
    const page = await context.newPage()
    await page.goto(`${TEST_ORIGIN}/@owner/hold-order?lang=en`)
    const first = page.frameLocator('iframe#deck').locator('section[id="1"] h1')
    await expect.poll(() => first.textContent()).toBe('<b>EN</b> 一ページ目')
    // WebKit does not always run two listeners of one message in the order they
    // were added, so the order of the last two is left to the unit tests.
    await expect
      .poll(async () => (await heldLog(page)).slice().sort())
      .toEqual(['held', 'released', 'translated'])
    expect((await heldLog(page))[0]).toBe('held')
    expect(
      await page
        .locator('iframe#deck')
        .evaluate((deck) => deck.getAttribute('style')),
    ).toBeNull()
  })
}, 30000)

test('F50-AC33: Given the service cannot translate, When an English reader opens public Japanese slides, Then the frame is let go without a translation', async () => {
  // A heading no other test translated: a stored translation would need no service.
  const { run, environment } = await translationReader(
    'hold-failure',
    '日本語の発表',
    '翻訳できないページ',
  )
  run.mockRejectedValue(new Error('down'))
  await withContext({ serving: { environment } }, async (context) => {
    await context.clearCookies()
    await context.addInitScript(WATCH_HOLD)
    const page = await context.newPage()
    await page.goto(`${TEST_ORIGIN}/@owner/hold-failure?lang=en`)
    await expect.poll(() => heldLog(page)).toEqual(['held', 'released'])
    const first = page.frameLocator('iframe#deck').locator('section[id="1"] h1')
    expect(await first.textContent()).toBe('翻訳できないページ')
  })
}, 30000)

test('F50-AC33: Given a translated page, When the frame is held again, Then it is transparent at once and fades in only when let go', async () => {
  const { environment } = await translationReader(
    'hold-at-once',
    '日本語の発表',
  )
  await withContext({ serving: { environment } }, async (context) => {
    await context.clearCookies()
    const page = await context.newPage()
    await page.goto(`${TEST_ORIGIN}/@owner/hold-at-once?lang=en`)
    const first = page.frameLocator('iframe#deck').locator('section[id="1"] h1')
    await expect.poll(() => first.textContent()).toBe('<b>EN</b> 一ページ目')
    const deck = page.locator('iframe#deck')
    await expect
      .poll(() => deck.getAttribute('data-translation-hold'))
      .toBeNull()
    // The opacity is read in the task that sets the mark: a fade out would still say 1.
    const held = await deck.evaluate((frame) => {
      frame.setAttribute('data-translation-hold', '')
      return getComputedStyle(frame).opacity
    })
    expect(held).toBe('0')
  })
}, 30000)

test('F50-AC33: Given a page where no script runs, When an English reader opens public Japanese slides, Then the frame shows the slides by itself after a few seconds', async () => {
  const { environment } = await translationReader(
    'hold-no-script',
    '日本語の発表',
  )
  await withContext(
    { serving: { environment }, javaScriptEnabled: false },
    async (context) => {
      await context.clearCookies()
      const page = await context.newPage()
      await page.goto(`${TEST_ORIGIN}/@owner/hold-no-script?lang=en`)
      const opacity = () =>
        page
          .locator('iframe#deck')
          .evaluate((deck) => getComputedStyle(deck).opacity)
      // The animation is what lets go: it is on the frame from the start.
      expect(
        await page
          .locator('iframe#deck')
          .evaluate((deck) => getComputedStyle(deck).animationName),
      ).toBe('translation-hold-release')
      await expect.poll(opacity, { timeout: 10000 }).toBe('1')
    },
  )
}, 30000)
