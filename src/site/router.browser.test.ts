import { openTestBrowser } from '../test-open-browser'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, afterEach, beforeAll, expect, test } from 'vitest'
import type { Browser, BrowserContext, Page, Route } from 'playwright'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { addExternalTalk } from '../communities/external-talk-store'
import { seedCommunity, seedTalkLink } from '../communities/test-communities'
import { uploadFiles } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  OWNER_ID,
  INVITED_ID,
  seedDeck,
  seedDeployment,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { pageReady, scrolledTo } from '../test-page-ready'

// The top page and the router are built by `pnpm build`; CI builds first.
const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const orm = drizzle(db)
/** A limiter that lets everything through: these tests make many requests. */
const open_ = { limit: async () => ({ success: true }) }
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
  AUTH_RATE_LIMITER: open_,
  UPLOAD_RATE_LIMITER: open_,
  MANAGEMENT_RATE_LIMITER: open_,
  VIEWER_RATE_LIMITER: open_,
  CONTENT_RATE_LIMITER: open_,
  PAGE_SHOT_RATE_LIMITER: open_,
} as unknown as Env

/** Pages answered with a change, by path: what a test needs to see. */
const rewrites = new Map<string, (html: string) => string>()

let ownerSession = ''
let secondId = ''
let draftId = ''
let browser: Browser

const SETTLE = { timeout: 10000 }

/** Slides that tell which page they show, as the viewer's tests do. */
const PAGED = `<!doctype html><title>paged</title><script src="/_preview/pages.js"></script>
  <button id="three" onclick="location.hash = '#3'">3</button>
  <button id="four" onclick="location.hash = '#4'">4</button>`

async function seedDeckPage(slug: string, readyAt: number, body: string) {
  const id = await seedPublic(db, slug, readyAt, `Deck ${slug}`)
  await storeIndex(id, body)
  return id
}

const originOf = (id: string) => `https://d-${id}.content.example`

/** Stores the one file of a version, as a finished upload would. */
async function storeIndex(id: string, body: string) {
  const key = `${id}/0/lease`
  await platform.env.UPLOADS.put(key, body)
  await orm.insert(uploadFiles).values({
    deployment_id: id,
    id: '0',
    path: 'index.html',
    size: body.length,
    sha256: 'a'.repeat(64),
    media_type: 'text/html; charset=utf-8',
    object_key: key,
  })
}

beforeAll(async () => {
  await applyMigrations(db)
  await seedDeck(db, 'unpublished')
  ownerSession = await signIn(env)
  await seedDeckPage('talk', 1, PAGED)
  secondId = await seedDeckPage('second', 2, PAGED)
  // Slides of an author who sends their own frame to the origin of another
  // deck: a public one, and a version that is only the author's.
  await seedDeck(db, 'draft')
  draftId = await seedDeployment(db, 'draft')
  await storeIndex(draftId, PAGED)
  await seedDeckPage(
    'wander',
    3,
    `<!doctype html><title>wander</title>
    <button id="public" onclick="location.href = '${originOf(secondId)}/'">public</button>
    <button id="draft" onclick="location.href = '${originOf(draftId)}/'">draft</button>`,
  )
  const meeting = 'https://meet.example/1'
  await seedCommunity(db, {
    id: 1,
    handle: 'meet',
    links: ['https://meet.example/'],
    now: 1,
  })
  await seedTalkLink(db, { deckId: 'talk', owner: OWNER_ID, url: meeting })
  await addExternalTalk(db, {
    communityId: 1,
    addedBy: OWNER_ID,
    now: 1,
    meetingUrl: meeting,
    url: 'https://slides.example/elsewhere',
    title: 'Elsewhere',
    presenter: '',
    playerUrl: null,
  })
  browser = await openTestBrowser()
}, 30_000)
afterEach(() => rewrites.clear())
afterAll(async () => {
  await browser?.close()
  await platform.dispose()
})

const isServed = (url: URL) =>
  url.hostname === 'slide.example' || url.hostname.endsWith('.content.example')

/** Answers the browser's requests with the Worker, as Cloudflare would. */
async function answer(route: Route) {
  const request = route.request()
  const url = new URL(request.url())
  if (!isServed(url)) return route.abort()
  // Miniflare's local proxy refuses an Origin outside its own hostnames.
  const { origin: _origin, ...headers } = await request.allHeaders()
  if (
    request.method() === 'POST' &&
    url.origin === TEST_ORIGIN &&
    new URL(request.frame().url()).origin === TEST_ORIGIN
  )
    headers['sec-fetch-site'] = 'same-origin'
  const body = request.postDataBuffer()
  const response = await server.fetch(
    new Request(url, {
      method: request.method(),
      headers,
      body:
        body && request.method() !== 'GET' ? new Uint8Array(body) : undefined,
      redirect: 'manual',
    }),
    env,
  )
  const kept = Object.fromEntries(response.headers)
  const rewrite = rewrites.get(url.pathname)
  await route.fulfill({
    status: response.status,
    headers: kept,
    // An answer to a HEAD has no body, whatever the page it stands for.
    body:
      request.method() === 'HEAD'
        ? undefined
        : rewrite
          ? rewrite(await response.text())
          : Buffer.from(await response.arrayBuffer()),
  })
}

// Signing in again invalidates an account’s previous session.
const newReaderSession = () => signIn(env, 'reader', { id: INVITED_ID })

async function withPage(
  cookie: string | null,
  use: (page: Page, context: BrowserContext, errors: string[]) => Promise<void>,
) {
  const context = await browser.newContext({ acceptDownloads: true })
  try {
    if (cookie) {
      await context.addCookies([
        {
          name: '__Host-slide_owner',
          value: cookie.split('=')[1] ?? '',
          url: TEST_ORIGIN,
          secure: true,
          httpOnly: true,
          sameSite: 'Lax',
        },
      ])
    }
    await context.route('**/*', answer)
    const page = await context.newPage()
    const errors: string[] = []
    page.on('console', (message) => {
      // A refused resource is told by its response, below.
      if (
        message.type() === 'error' &&
        !message.text().startsWith('Failed to load resource')
      )
        errors.push(message.text())
    })
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('response', (response) => {
      // The covers of slides made for a test are not taken by the stand-in,
      // and a face answers 404 for a person with no picture, by design.
      if (
        response.status() >= 400 &&
        !response.url().includes('/covers/') &&
        !response.url().includes('/avatars/')
      )
        errors.push(`${response.request().method()} ${response.url()}`)
    })
    page.on('requestfailed', (request) => {
      // A request the page gave up on (a move made over another) is not a failure.
      if (request.failure()?.errorText !== 'net::ERR_ABORTED')
        errors.push(`failed ${request.url()}`)
    })
    try {
      await use(page, context, errors)
    } catch (error) {
      if (process.env.ROUTER_SHOTS) console.log(errors)
      if (process.env.ROUTER_SHOTS)
        await page
          .screenshot({ path: `${process.env.ROUTER_SHOTS}/failed.png` })
          .catch(() => {})
      throw error
    }
  } finally {
    await context.close()
  }
}

type Marked = Window &
  typeof globalThis & { __page?: number; __header?: Element | null }

/** Remembers this document and its header, to tell a move from a reload. */
const mark = (page: Page) =>
  page.evaluate(() => {
    const w = window as Marked
    w.__page = 1
    w.__header = document.querySelector('.site-header')
  })

/** Whether the document and the header are the ones that were marked. */
const kept = (page: Page) =>
  page.evaluate(() => {
    const w = window as Marked
    return {
      document: w.__page === 1,
      header:
        w.__header !== undefined &&
        w.__header === document.querySelector('.site-header'),
      navigations: performance.getEntriesByType('navigation').length,
    }
  })

const path = (page: Page) => new URL(page.url()).pathname

/** Presses a link and waits for the router to finish its move. */
async function follow(page: Page, selector: string, by?: 'keyboard') {
  const link = page.locator(selector).first()
  await (by ? link.press('Enter') : link.click())
  await expect
    .poll(
      () =>
        page.evaluate(() =>
          document.documentElement.hasAttribute('data-bf-navigating'),
        ),
      SETTLE,
    )
    .toBe(false)
}

/** Opens the account menu in the header and presses one of its links. */
async function viaMenu(page: Page, href: string) {
  await page.locator('.site-header summary.avatar').click()
  await follow(page, `.site-header .menu-items a[href="${href}"]`)
}

/** The menu may be seen before its component is awake, which alone gives it a title. */
const waitForHeader = (page: Page) =>
  page.locator('.site-header summary.avatar[title]').waitFor(SETTLE)

/** Different stylesheet builds require the destination's complete document. */
const sharesStylesheet = (page: Page, target: string) =>
  page.evaluate(async (href) => {
    const current =
      document.head
        .querySelector('link[data-service-stylesheet]')
        ?.getAttribute('href') ?? null
    const response = await fetch(href, { method: 'HEAD' })
    return response.headers.get('X-Service-Stylesheet') === current
  }, target)

test('F03-AC50, F03-AC233: Given a signed-in author, When they move between the profile, the slides, a slide, settings and help by links, Then compatible moves keep the header and a change of policy or stylesheet loads the destination document', async () => {
  await withPage(ownerSession, async (page, _context, errors) => {
    await page.goto(`${TEST_ORIGIN}/`)
    await waitForHeader(page)
    await mark(page)
    const walk: [string, () => Promise<void>][] = [
      ['/@owner', () => viaMenu(page, '/@owner')],
      ['/', () => follow(page, 'a.brand')],
      ['/my/slides', () => viaMenu(page, '/my/slides')],
      ['/my/slides/talk', () => follow(page, 'a[href="/my/slides/talk"]')],
      ['/settings', () => viaMenu(page, '/settings')],
      ['/help', () => follow(page, '.site-footer a[href="/help"]')],
    ]
    for (const [expected, move] of walk) {
      const sameSheet = await sharesStylesheet(page, expected)
      await move()
      await expect.poll(() => path(page), SETTLE).toBe(expected)
      if (expected === '/' || !sameSheet) {
        // The top page also shows the images of any site (F44-AC57).
        await waitForHeader(page)
        expect((await kept(page)).document).toBe(false)
        await mark(page)
        continue
      }
      expect(await kept(page)).toEqual({
        document: true,
        header: true,
        navigations: 1,
      })
    }
    expect(errors).toEqual([])
  })
}, 60000)

test('F03-AC73: Given a page that allows no form, When the reader moves to a page with forms, Then the page is loaded whole, so its forms are allowed by its own policy', async () => {
  await withPage(ownerSession, async (page) => {
    for (const [from, to] of [['/terms', '/settings']] as const) {
      await page.goto(`${TEST_ORIGIN}${from}`)
      await waitForHeader(page)
      await mark(page)
      await page.locator('.site-header summary.avatar').click()
      const asked = page.waitForRequest(
        (request) =>
          new URL(request.url()).pathname === to &&
          request.isNavigationRequest(),
      )
      await page.locator(`.site-header .menu-items a[href="${to}"]`).click()
      expect((await asked).isNavigationRequest()).toBe(true)
      await page.waitForURL(`${TEST_ORIGIN}${to}`)
      expect(
        await page.evaluate(() => (window as Marked).__page),
      ).toBeUndefined()
    }
  })
}, 60000)

test('F03-AC73: Given a page with forms, When the reader moves to a page that allows no form with the same stylesheet, Then the document stays', async () => {
  await withPage(ownerSession, async (page) => {
    // Hold the stylesheet constant to exercise the direction of the CSP check.
    const fixture = TEST_ORIGIN + '/privacy?form-fixture'
    await page.route(fixture, async (route) => {
      const response = await server.fetch(
        new Request(TEST_ORIGIN + '/privacy'),
        env,
      )
      const headers = Object.fromEntries(response.headers)
      headers['content-security-policy'] = headers[
        'content-security-policy'
      ].replace("form-action 'none'", "form-action 'self'")
      const body = (await response.text()).replace(
        '</main>',
        '<form method="post"></form></main>',
      )
      await route.fulfill({
        status: 200,
        headers,
        body: route.request().method() === 'HEAD' ? undefined : body,
      })
    })
    const source = await page.goto(fixture)
    expect(source?.headers()['content-security-policy']).toContain(
      "form-action 'self'",
    )
    await page.locator('main form').waitFor({ state: 'attached' })
    await waitForHeader(page)
    expect(await sharesStylesheet(page, '/terms')).toBe(true)
    await mark(page)
    await follow(page, '.site-footer a[href="/terms"]')
    await expect.poll(() => path(page), SETTLE).toBe('/terms')
    expect((await kept(page)).document).toBe(true)
  })
}, 30000)

test.each(['/help?q=zip', '/mutes/new?handle=reader'])(
  'F03-AC73: Given a form at %s, when moving to the terms, then compatible stylesheets keep the document',
  async (from) => {
    await newReaderSession()
    await withPage(ownerSession, async (page) => {
      await page.goto(TEST_ORIGIN + from)
      await page.locator('main form').first().waitFor()
      await waitForHeader(page)
      const sameSheet = await sharesStylesheet(page, '/terms')
      if (from.startsWith('/help')) expect(sameSheet).toBe(true)
      await mark(page)
      await follow(page, '.site-footer a[href="/terms"]')
      await expect.poll(() => path(page), SETTLE).toBe('/terms')
      expect((await kept(page)).document).toBe(sameSheet)
    })
  },
  30000,
)

test('F03-AC71: Given the viewer of slides that send their own frame to the origin of another deck, When they do, Then the policy refuses it before a request is made', async () => {
  await withPage(ownerSession, async (page) => {
    const reached = new Set<string>()
    page.on('request', (request) => reached.add(new URL(request.url()).origin))
    for (const [button, id] of [
      ['public', secondId],
      ['draft', draftId],
    ]) {
      await page.goto(`${TEST_ORIGIN}/@owner/wander`)
      const violations = await page.evaluateHandle(() => {
        const blocked: string[] = []
        document.addEventListener('securitypolicyviolation', (event) => {
          if (event.effectiveDirective === 'frame-src')
            blocked.push(new URL(event.blockedURI).origin)
        })
        return blocked
      })
      const frame = page.frameLocator('iframe#deck')
      // A press made while the deck is still loading can be lost with the
      // document it was made on, so the press waits for the deck to be loaded.
      const deck = await (
        await page.locator('iframe#deck').elementHandle()
      )?.contentFrame()
      await deck?.waitForLoadState('load', SETTLE)
      await frame.locator(`#${button}`).click(SETTLE)
      await expect
        .poll(() => violations.jsonValue(), SETTLE)
        .toContain(originOf(id))
      expect(reached.has(originOf(id))).toBe(false)
      expect(await frame.locator('#three').count()).toBe(0)
      expect(path(page)).toBe('/@owner/wander')
    }
  })
}, 60000)

test('F03-AC72: Given a move into the viewer, or out of it, When the link is followed, Then the page is loaded whole', async () => {
  await withPage(ownerSession, async (page) => {
    await page.goto(`${TEST_ORIGIN}/`)
    await waitForHeader(page)
    await mark(page)
    const into = page.waitForRequest(
      (request) =>
        new URL(request.url()).pathname === '/@owner/talk' &&
        request.isNavigationRequest(),
    )
    await page.locator('a[href$="/@owner/talk"]').first().click()
    await into
    await page.waitForURL(`${TEST_ORIGIN}/@owner/talk`)
    expect(await page.evaluate(() => (window as Marked).__page)).toBeUndefined()
    await mark(page)
    const out = page.waitForRequest(
      (request) =>
        new URL(request.url()).pathname === '/help' &&
        request.isNavigationRequest(),
    )
    await page.locator('.site-footer a[href="/help"]').click()
    await out
    await page.waitForURL(`${TEST_ORIGIN}/help`)
    expect(await page.evaluate(() => (window as Marked).__page)).toBeUndefined()
  })
}, 60000)

/** What a page says about itself: the title and the link-preview metadata. */
const facts = (page: Page) =>
  page.evaluate(() => {
    const content = (selector: string) =>
      document.querySelector(selector)?.getAttribute('content') ?? null
    return {
      title: document.title,
      description: content('meta[name="description"]'),
      ogUrl: content('meta[property="og:url"]'),
      ogImage: content('meta[property="og:image"]'),
      ogTitle: content('meta[property="og:title"]'),
    }
  })

/** What has the focus, and whether a ring is drawn around it. */
const focusHere = (page: Page) =>
  page.evaluate(() => ({
    tag: document.activeElement!.tagName,
    ring: getComputedStyle(document.activeElement!).outlineStyle,
  }))

test('F03-AC53, F03-AC300: Given a move to a page with no heading, When it has come, Then the focus is on main, with no ring around the page', async () => {
  await withPage(null, async (page) => {
    // The contact page, answered without its headings.
    rewrites.set('/contact', (html) =>
      html.replace(/<h[12][\s\S]*?<\/h[12]>/g, ''),
    )
    await page.goto(`${TEST_ORIGIN}/terms`)
    await mark(page)
    await follow(page, '.site-footer a[href="/contact"]', 'keyboard')
    await expect.poll(() => path(page), SETTLE).toBe('/contact')
    expect(await page.locator('main h1, main h2').count()).toBe(0)
    expect(await focusHere(page)).toEqual({ tag: 'MAIN', ring: 'none' })
  })
}, 30000)

test('F03-AC304: Given a press, When the focus is brought on as Safari does it then, with a ring, Then a link has none until a key is pressed, and a field has one', async () => {
  await withPage(null, async (page) => {
    await page.goto(`${TEST_ORIGIN}/help`)
    const bring = (to: string) =>
      page
        .locator(to)
        .first()
        .evaluate((part: HTMLElement) =>
          part.focus({ focusVisible: true } as FocusOptions),
        )
    await page.mouse.click(2, 2)
    await bring('main a')
    expect(await focusHere(page)).toEqual({ tag: 'A', ring: 'none' })
    await page.keyboard.press('Shift')
    expect(await focusHere(page)).toEqual({ tag: 'A', ring: 'solid' })
    await page.mouse.click(2, 2)
    await bring('main input[type="search"]')
    expect(await focusHere(page)).toEqual({ tag: 'INPUT', ring: 'solid' })
  })
}, 30000)

test('F03-AC54: Given moves from the terms to the privacy policy and to the contact page, When the reader goes back from a page read anew, or back twice and forward twice, Then each page is shown again, and the moves load no page whole', async () => {
  await withPage(null, async (page) => {
    const heading = () => page.locator('main h1').first().textContent()
    await page.goto(`${TEST_ORIGIN}/terms`)
    const terms = await heading()
    await follow(page, '.site-footer a[href="/privacy"]')
    // As when a reader comes back from a slide, and the page is read again.
    await page.reload()
    await mark(page)
    await page.goBack()
    await expect.poll(heading, SETTLE).toBe(terms)
    expect(path(page)).toBe('/terms')

    await follow(page, '.site-footer a[href="/privacy"]')
    await follow(page, '.site-footer a[href="/contact"]')
    await expect.poll(() => path(page), SETTLE).toBe('/contact')
    const contact = await heading()
    await page.goBack()
    await expect.poll(() => path(page), SETTLE).toBe('/privacy')
    await expect.poll(heading, SETTLE).toContain('プライバシーポリシー')
    await page.goBack()
    await expect.poll(() => path(page), SETTLE).toBe('/terms')
    await page.goForward()
    await expect.poll(() => path(page), SETTLE).toBe('/privacy')
    await page.goForward()
    await expect.poll(heading, SETTLE).toBe(contact)
    expect(await kept(page)).toEqual({
      document: true,
      header: true,
      navigations: 1,
    })
  })
}, 30000)

/** A request that did not end; some browsers say so of one they gave up on too. */
const isGivenUp = (error: string) => error.startsWith('failed ')

/** Has the files of the parts wait, from now on, until they come or are lost. */
async function holdParts(page: Page) {
  const { promise, resolve } = Promise.withResolvers<'come' | 'lost'>()
  const asked: string[] = []
  let isOver = false
  await page.route('**/components/assets/**', async (route) => {
    if (isOver) return answer(route)
    asked.push(route.request().url())
    await ((await promise) === 'lost' ? route.abort() : answer(route))
  })
  return {
    end(how: 'come' | 'lost') {
      isOver = true
      resolve(how)
    },
    /** When all that were asked for have come and run, and what waited for them. */
    async run() {
      await page.evaluate(
        `Promise.all(${JSON.stringify(asked)}.map((url) => import(url)))`,
      )
      await page.evaluate(
        () =>
          new Promise((done) =>
            requestAnimationFrame(() => requestAnimationFrame(done)),
          ),
      )
      return asked.length
    },
  }
}

test('F03-AC54: Given a page on the screen whose parts are still on their way, When the reader goes back at once and the parts come first, Then the page before it is there, where they left it', async () => {
  await withPage(null, async (page, _context, errors) => {
    const place = () => page.evaluate(() => window.scrollY)
    await page.setViewportSize({ width: 1280, height: 420 })
    await page.goto(`${TEST_ORIGIN}/help`)
    await page.goto(`${TEST_ORIGIN}/`)
    await pageReady(page)
    await page.evaluate(() => window.scrollTo(0, 60))
    const parts = await holdParts(page)
    await page.locator('.poster-name a').first().click()
    await page.locator('.gathering').waitFor()
    expect(path(page)).toBe('/link/meet.example/1')
    const top = Promise.withResolvers<void>()
    await page.route(`${TEST_ORIGIN}/`, async (route) => {
      await top.promise
      await answer(route)
    })
    await page.goBack()
    parts.end('come')
    expect(await parts.run()).toBeGreaterThan(0)
    top.resolve()
    await page.locator('.poster-name a').first().waitFor()
    expect(path(page)).toBe('/')
    await expect.poll(place, SETTLE).toBe(60)
    expect(errors.filter((error) => !isGivenUp(error))).toEqual([])
  })
}, 30000)

test('F03-AC54: Given a page that comes, When the reader goes back in that very moment, and again as the other is there, Then the page of the address is the one on the screen', async () => {
  await withPage(null, async (page) => {
    await page.goto(`${TEST_ORIGIN}/help`)
    await page.goto(`${TEST_ORIGIN}/`)
    await pageReady(page)
    /** Turns back, or on, in the task after the next page has been put there. */
    const turnAsItComes = (by: -1 | 1) =>
      page.evaluate((by) => {
        const main = document.querySelector('main')!
        new MutationObserver((_, observer) => {
          observer.disconnect()
          setTimeout(() => history.go(by))
        }).observe(main, { childList: true })
      }, by)
    const settled = () =>
      page.evaluate(() => {
        const isMoving =
          document.documentElement.hasAttribute('data-bf-navigating')
        const at = document.querySelector('.gathering') ? 'gathering' : 'top'
        return `${location.pathname} ${isMoving ? 'moving' : at}`
      })
    await turnAsItComes(-1)
    await page.locator('.poster-name a').first().click()
    await expect.poll(settled, SETTLE).toBe('/ top')
    await turnAsItComes(-1)
    await page.goForward()
    await expect.poll(settled, SETTLE).toBe('/ top')
    await page.goForward()
    await expect.poll(settled, SETTLE).toBe('/link/meet.example/1 gathering')
    await turnAsItComes(1)
    await page.goBack()
    await expect.poll(settled, SETTLE).toBe('/link/meet.example/1 gathering')
  })
}, 30000)

test.each([
  ['are still on their way', 'come'],
  ['are lost on their way', 'lost'],
] as const)(
  'F03-AC54: Given a page chosen from the menu whose parts %s, When the reader goes on and then back, Then that page is there and works, and the menu was closed as it came',
  async (_, end) => {
    await withPage(ownerSession, async (page, _context, errors) => {
      const heading = () => page.locator('main h1').first().textContent()
      await page.goto(`${TEST_ORIGIN}/`)
      await waitForHeader(page)
      const top = await heading()
      const parts = await holdParts(page)
      const menu = page.locator('.site-header .account details[data-menu]')
      await menu.locator('summary.avatar').click()
      await menu.locator('a[href="/my/slides"]').click()
      await expect.poll(heading, SETTLE).not.toBe(top)
      const slides = await heading()
      expect(path(page)).toBe('/my/slides')
      expect(await menu.getAttribute('open')).toBeNull()
      await page.locator('main a[href^="/my/slides/"]').first().click()
      await expect.poll(heading, SETTLE).not.toBe(slides)
      parts.end(end)
      await page.goBack()
      await expect.poll(heading, SETTLE).toBe(slides)
      expect(path(page)).toBe('/my/slides')
      const choose = page.locator('[data-drop-choose]')
      await expect.poll(() => choose.isEnabled(), SETTLE).toBe(true)
      const lost = errors.filter((error) => error.includes('/assets/'))
      expect(lost.length > 0).toBe(end === 'lost')
      expect(errors.filter((error) => !isGivenUp(error))).toEqual([])
    })
  },
  30000,
)

test('F03-AC55: Given a visitor who is not signed in, When they press the way in, Then the page is loaded whole, to the sign-in', async () => {
  await withPage(null, async (page) => {
    await page.goto(`${TEST_ORIGIN}/help`)
    await mark(page)
    const link = page.locator('.site-header .account a.sign-in')
    await link.waitFor({ state: 'visible', ...SETTLE })
    const asked = page.waitForRequest((request) =>
      request.url().includes('/login'),
    )
    await link.click()
    const request = await asked
    expect(request.isNavigationRequest()).toBe(true)
    expect(request.headers()['x-slide-move']).toBeUndefined()
  })
}, 30000)

test('F03-AC55: Given a signed-in author, When they sign out, Then the page is loaded again, whole, as a visitor', async () => {
  await withPage(await newReaderSession(), async (page) => {
    await page.goto(`${TEST_ORIGIN}/settings/account`)
    await waitForHeader(page)
    await mark(page)
    await page.getByRole('button', { name: 'この端末からログアウト' }).click()
    await expect
      .poll(() => page.evaluate(() => (window as Marked).__page), SETTLE)
      .toBeUndefined()
    await page
      .locator('.site-header .account a.sign-in')
      .waitFor({ state: 'visible', ...SETTLE })
  })
}, 30000)

test('F03-AC55: Given the settings page, When the author sends the form that deletes the account, Then it is a page load of its own, not a move in the frame', async () => {
  await withPage(await newReaderSession(), async (page) => {
    await page.goto(`${TEST_ORIGIN}/settings/account`)
    await waitForHeader(page)
    await mark(page)
    const form = page.locator('form[action="/account/delete"]')
    expect(await form.count()).toBe(1)
    const sent = page.waitForRequest((request) =>
      request.url().endsWith('/account/delete'),
    )
    // The form asks for the author's name first; sending it as it is, is
    // enough to see that it goes as a page load of its own.
    await form.evaluate((element: HTMLFormElement) =>
      HTMLFormElement.prototype.submit.call(element),
    )
    const request = await sent
    expect(request.isNavigationRequest()).toBe(true)
    expect(request.method()).toBe('POST')
  })
}, 30000)

test('F03-AC56: Given a link to another site, When it is pressed, Then the router leaves it to the browser', async () => {
  await withPage(ownerSession, async (page, context) => {
    // The other site answers a plain page, so the move ends in a settled
    // document instead of a network error page that a later move could race.
    await context.route('https://elsewhere.example/**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: '<!doctype html><title>elsewhere</title><p>elsewhere</p>',
      }),
    )
    await page.goto(`${TEST_ORIGIN}/help`)
    await mark(page)
    await page.evaluate(() => {
      document
        .querySelector('main')
        ?.insertAdjacentHTML(
          'beforeend',
          '<a id="other-site" href="https://elsewhere.example/landing">other-site</a>',
        )
    })
    const navigated = page.waitForRequest((request) =>
      request.url().startsWith('https://elsewhere.example/'),
    )
    await page.locator('#other-site').click()
    expect((await navigated).isNavigationRequest()).toBe(true)
    await page.waitForURL('https://elsewhere.example/landing')
    expect(await page.locator('p').textContent()).toBe('elsewhere')
  })
}, 30000)

test('F03-AC69: Given a link to a download, When it is pressed, Then the router leaves it to the browser and keeps the document', async () => {
  await withPage(ownerSession, async (page) => {
    await page.goto(`${TEST_ORIGIN}/help`)
    await mark(page)
    await page.evaluate(() => {
      document
        .querySelector('main')
        ?.insertAdjacentHTML(
          'beforeend',
          '<a id="file" href="/help" download="help.html">file</a>',
        )
    })
    const download = page.waitForEvent('download')
    await page.locator('#file').click()
    expect((await download).suggestedFilename()).toBe('help.html')
    expect((await kept(page)).document).toBe(true)
  })
}, 30000)

test('F03-AC61: Given a browser that runs no script, When a link is followed, Then the page is loaded whole as it always was', async () => {
  const context = await browser.newContext({ javaScriptEnabled: false })
  try {
    await context.route('**/*', answer)
    const page = await context.newPage()
    await page.goto(`${TEST_ORIGIN}/`)
    await page.locator('.site-footer a[href="/help"]').click()
    await page.waitForURL(`${TEST_ORIGIN}/help`)
    expect(await page.locator('main h1').first().textContent()).toBe('ヘルプ')
    expect(
      await page
        .locator('.site-header noscript a, .site-header a.brand')
        .count(),
    ).toBeGreaterThan(0)
  } finally {
    await context.close()
  }
}, 30000)

/** What a page's elements are drawn as, for the styles a page brings. */
const drawn = (page: Page, selectors: readonly string[]) =>
  page.evaluate((list) => {
    const keys = [
      'display',
      'maxWidth',
      'padding',
      'color',
      'backgroundColor',
      'fontSize',
      'fontWeight',
      'gap',
      'lineHeight',
    ] as const
    const rows = list.map((selector) => {
      const element = document.querySelector(selector)
      if (!element) return [selector, null]
      const style = getComputedStyle(element)
      return [
        selector,
        {
          ...Object.fromEntries(keys.map((k) => [k, style[k]])),
          // Where the page sits and how wide it is; what is inside it waits
          // for the images and the session, so only the page itself is told.
          ...(selector === '.page'
            ? {
                width: element.getBoundingClientRect().width,
                left: element.getBoundingClientRect().left,
              }
            : {}),
        },
      ]
    })
    // The width the page is drawn at, so a difference of it is told apart.
    return [['width', window.innerWidth], ...rows]
  }, selectors)

test('F03-AC51, F03-AC67: Given help and terms reached by the router, When compared with a full load, Then the metadata follows the move from the help search results and the styles follow the move from settings', async () => {
  await withPage(ownerSession, async (page, context) => {
    await page.goto(`${TEST_ORIGIN}/help?q=slide`)
    await waitForHeader(page)
    await mark(page)
    let previousTitle = await page.title()
    const fromSettings = await context.newPage()
    for (const [target, selectors] of [
      [
        '/help',
        ['main', '.page', '.help-search', '.help-aims', '.help-aim h2'],
      ],
      ['/terms', ['main', '.page', '.page h1', '.legal', '.legal h2', 'ul']],
    ] as const) {
      const link = `.site-footer a[href="${target}"]`
      await follow(page, link)
      await expect.poll(() => path(page), SETTLE).toBe(target)
      const current = await facts(page)
      expect((await kept(page)).document).toBe(true)
      expect(current.title).not.toBe(previousTitle)
      previousTitle = current.title

      await fromSettings.goto(`${TEST_ORIGIN}/settings`)
      await waitForHeader(fromSettings)
      await mark(fromSettings)
      const sameSheet = await sharesStylesheet(fromSettings, target)
      await follow(fromSettings, link)
      await expect.poll(() => path(fromSettings), SETTLE).toBe(target)
      const moved = await drawn(fromSettings, selectors)
      expect((await kept(fromSettings)).document).toBe(sameSheet)

      await fromSettings.reload()
      await waitForHeader(fromSettings)
      expect(current).toEqual(await facts(fromSettings))
      await expectMatchingStyles(moved, fromSettings, selectors)
    }
  })
}, 30_000)

async function expectMatchingStyles(
  moved: Awaited<ReturnType<typeof drawn>>,
  reference: Page,
  selectors: readonly string[],
) {
  expect(moved).toEqual(await drawn(reference, selectors))
  expect(moved.filter(([, style]) => style === null)).toEqual([])
}

test.each([
  ['/contact', ['main', '.page', '.address', '.address a']],
  ['/my/slides', ['main', '.page', '.drop-zone', '.page h1']],
])(
  'F03-AC67: Given a move to %s, When the page has come, Then its elements are drawn as they are when the page is loaded whole',
  async (target, selectors) => {
    await withPage(ownerSession, async (page, context) => {
      // A page whose policy allows a page's pictures is the one to move from.
      await page.goto(
        `${TEST_ORIGIN}${target === '/my/slides' ? '/' : '/settings'}`,
      )
      await waitForHeader(page)
      await mark(page)
      const sameSheet = await sharesStylesheet(page, target)
      const href = target
      await page.evaluate((to: string) => {
        document
          .querySelector('main')
          ?.insertAdjacentHTML('beforeend', `<a id="go" href="${to}">go</a>`)
      }, href)
      await follow(page, '#go')
      await expect.poll(() => path(page), SETTLE).toBe(target)
      expect((await kept(page)).document).toBe(sameSheet)
      const moved = await drawn(page, selectors)
      const other = await context.newPage()
      await other.goto(`${TEST_ORIGIN}${target}`)
      await waitForHeader(other)
      await expectMatchingStyles(moved, other, selectors)
    })
  },
  30000,
)

test('F03-AC67: Given a move from the help to a page, When the page has come, Then the help’s own styles are gone with the help', async () => {
  await withPage(null, async (page) => {
    await page.goto(`${TEST_ORIGIN}/help`)
    await mark(page)
    const sheet = page.locator('link[data-service-stylesheet]')
    const href = await sheet.getAttribute('href')
    expect(href).toMatch(/\.css$/)
    expect(await page.locator('main style').count()).toBe(0)
    await follow(page, '.site-footer a[href="/terms"]')
    await expect.poll(() => path(page), SETTLE).toBe('/terms')
    expect(await sheet.getAttribute('href')).toBe(href)
    expect((await kept(page)).document).toBe(true)
    expect(await page.locator('main .help-aims, main style').count()).toBe(0)
  })
}, 30000)

test('F03-AC68: Given moves between the top page and the page of the slides, When each has come, Then its drop frame is ready to take a file, as when the page is loaded whole, and again on the second move to it', async () => {
  await withPage(ownerSession, async (page) => {
    await page.goto(`${TEST_ORIGIN}/my/slides`)
    await waitForHeader(page)
    await mark(page)
    for (let round = 0; round < 2; round += 1) {
      await follow(page, 'a.brand')
      await expect.poll(() => path(page), SETTLE).toBe('/')
      await viaMenu(page, '/my/slides')
      await expect.poll(() => path(page), SETTLE).toBe('/my/slides')
      const choose = page.locator('[data-drop-zone] [data-drop-choose]').first()
      await expect.poll(() => choose.isEnabled(), SETTLE).toBe(true)
      const chooser = page.waitForEvent('filechooser')
      await choose.click()
      await chooser
    }
    // The moves to the top are page loads (F44-AC58), the others are not.
    expect((await kept(page)).document).toBe(false)
  })
}, 60000)

test('F03-AC279, F03-AC251: Given a signed-in author who went to another page inside the frame, When they choose another language in the menu of their account by the keyboard, Then the page they are on comes whole in that language, and the menu has it folded', async () => {
  await withPage(await newReaderSession(), async (page) => {
    await page.goto(`${TEST_ORIGIN}/help?q=slide`)
    await waitForHeader(page)
    await mark(page)
    await follow(page, '.site-footer a[href="/help"]')
    await expect.poll(() => page.url(), SETTLE).toBe(`${TEST_ORIGIN}/help`)
    expect(await kept(page)).toMatchObject({ document: true, header: true })
    const icon = page.locator('.site-header summary.avatar')
    const row = page.locator('.site-header .language-row summary')
    const english = row.locator('..').getByRole('link', { name: 'English' })
    /** The menu is open or not, and the page was told so. */
    const isTold = (isOpen: boolean) =>
      expect
        .poll(() => icon.getAttribute('aria-expanded'), SETTLE)
        .toBe(String(isOpen))
    await icon.press('Enter')
    await isTold(true)
    await row.press('Enter')
    await english.waitFor(SETTLE)
    // Folded again the next time.
    await page.keyboard.press('Escape')
    await isTold(false)
    await icon.press('Enter')
    await isTold(true)
    expect(await english.isVisible()).toBe(false)

    await row.press('Enter')
    await english.press('Enter')
    await page.waitForURL(`${TEST_ORIGIN}/help?lang=en`)
    expect(await page.locator('main h1').first().textContent()).toBe('Help')
    expect(await page.evaluate(() => (window as Marked).__page)).toBeUndefined()
    expect(await row.getAttribute('aria-label')).toBe('Language: English')
  })
}, 30000)

test('F03-AC53, F03-AC300, F03-AC233, F03-AC251: Given a visitor on the help search results, When they open help and choose another language by the keyboard, Then the help heading takes focus on the first move, without a ring, and the second loads the translated page whole', async () => {
  await withPage(null, async (page) => {
    await page.goto(`${TEST_ORIGIN}/help?q=slide`)
    await mark(page)
    await follow(page, '.site-footer a[href="/help"]', 'keyboard')
    await expect.poll(() => path(page), SETTLE).toBe('/help')
    expect(
      await page.evaluate(() => ({
        tag: document.activeElement?.tagName,
        text: document.activeElement?.textContent,
        inMain: document.activeElement?.closest('main') !== null,
        heading: document.querySelector('main h1, main h2')?.textContent,
      })),
    ).toEqual({ tag: 'H1', text: 'ヘルプ', inMain: true, heading: 'ヘルプ' })
    expect(await focusHere(page)).toEqual({ tag: 'H1', ring: 'none' })
    // Copying or opening the link in another tab uses its href without a primary click.
    expect(
      await page.locator('.language a[hreflang="en"]').getAttribute('href'),
    ).toBe('/help?lang=en')
    const asked = page.waitForRequest((request) =>
      request.url().endsWith('/help?lang=en'),
    )
    await page.locator('.language summary').press('Enter')
    await page.keyboard.press('Tab')
    await page.keyboard.press('Enter')
    // The header stayed through the move, but the link names the page now
    // shown, not the help search results it was made for.
    expect((await asked).isNavigationRequest()).toBe(true)
    await page.waitForURL(`${TEST_ORIGIN}/help?lang=en`)
    expect(await page.locator('main h1').first().textContent()).toBe('Help')
    expect(await page.evaluate(() => (window as Marked).__page)).toBeUndefined()
  })
}, 30000)
/**
 * Counts, in the page, what a second binding of /share.js would repeat: the
 * texts written to the clipboard, the addresses written to the history, and
 * the changes made to a share menu's aria-expanded.
 */
async function spyOn(context: BrowserContext) {
  await context.addInitScript(() => {
    const w = window as unknown as {
      __writes: string[]
      __addresses: string[]
      __expanded: number
    }
    w.__writes = []
    w.__addresses = []
    w.__expanded = 0
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          w.__writes.push(text)
        },
      },
    })
    const replace = history.replaceState.bind(history)
    history.replaceState = (state: unknown, title: string, url?: unknown) => {
      w.__addresses.push(String(url))
      return replace(state, title, url as string)
    }
    addEventListener('DOMContentLoaded', () => {
      new MutationObserver((records) => {
        w.__expanded += records.filter(
          (record) => record.attributeName === 'aria-expanded',
        ).length
      }).observe(document.body, {
        subtree: true,
        attributes: true,
        attributeFilter: ['aria-expanded'],
      })
    })
  })
}

type Spied = Window & {
  __writes: string[]
  __addresses: string[]
  __expanded: number
}

const spied = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as Spied
    return {
      writes: w.__writes,
      addresses: w.__addresses,
      expanded: w.__expanded,
    }
  })

const resetSpy = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as Spied
    w.__writes = []
    w.__addresses = []
    w.__expanded = 0
  })

/**
 * Uses a viewer that was moved to: opens and closes the share menu, copies
 * the link, and turns the slides to page 3. Each is seen once, and only once.
 */
async function useViewer(page: Page, slug: string, turn = 3) {
  const frame = page.frameLocator('iframe#deck')
  await frame.locator('#three').waitFor({ state: 'attached', ...SETTLE })
  await page.locator('#viewer-page-url').waitFor({ state: 'attached' })
  await resetSpy(page)
  const summary = page.locator('details.share-menu > summary')
  const isOpen = () =>
    page
      .locator('details.share-menu')
      .evaluate((menu) => menu.hasAttribute('open'))
  await summary.click()
  await expect.poll(isOpen, SETTLE).toBe(true)
  await summary.click()
  await expect.poll(isOpen, SETTLE).toBe(false)
  // One press opens it, one closes it: two changes of aria-expanded.
  await expect.poll(async () => (await spied(page)).expanded, SETTLE).toBe(2)
  await summary.click()
  const copy = page.locator('button[data-viewer-copy="share-url"]')
  await scrolledTo(copy)
  await copy.click()
  await expect
    .poll(async () => (await spied(page)).writes, SETTLE)
    .toEqual([`${TEST_ORIGIN}/@owner/${slug}`])
  await frame.locator(turn === 3 ? '#three' : '#four').click()
  await expect.poll(() => path(page), SETTLE).toBe(`/@owner/${slug}/${turn}`)
  // A moment for a second listener to show itself, if there were one.
  await new Promise((resolve) => setTimeout(resolve, 300))
  const seen = await spied(page)
  expect(
    seen.addresses.filter((address) => address === `/@owner/${slug}/${turn}`),
  ).toHaveLength(1)
  expect(seen.writes).toHaveLength(1)
  expect(await page.locator('#viewer-page-url').inputValue()).toBe(
    `${TEST_ORIGIN}/@owner/${slug}/${turn}`,
  )
}

/** Opens the viewer by its link on the top page: a page load of its own. */
async function openViewer(page: Page, slug: string) {
  await page.goto(`${TEST_ORIGIN}/`)
  await waitForHeader(page)
  const loaded = page.waitForURL(`${TEST_ORIGIN}/@owner/${slug}`)
  await page.locator(`a[href$="/@owner/${slug}"]`).first().click()
  await loaded
}

test('F03-AC57, F03-AC58, F03-AC59, F03-AC60: Given a viewer opened from the top page, and again after leaving it, When the reader uses each, Then the share menu, the copy and the address each act once', async () => {
  await withPage(ownerSession, async (page, context) => {
    await spyOn(context)
    await openViewer(page, 'talk')
    await useViewer(page, 'talk')
    await openViewer(page, 'second')
    await useViewer(page, 'second')
    await openViewer(page, 'talk')
    await useViewer(page, 'talk', 4)
  })
}, 90000)

type Shifted = Window & { __shift?: number }

/** Counts, from now on, how far the page moves under the reader's eyes. */
async function watchShifts(context: BrowserContext) {
  await context.addInitScript(() => {
    const w = window as Shifted
    w.__shift = 0
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as unknown as {
        value: number
        hadRecentInput: boolean
      }[])
        if (!entry.hadRecentInput) w.__shift = (w.__shift ?? 0) + entry.value
    }).observe({ type: 'layout-shift', buffered: true })
  })
}

const shifted = (page: Page) =>
  page.evaluate(() => (window as Shifted).__shift ?? 0)

const settledHome = async (page: Page) => {
  await expect
    .poll(() => page.locator('.slide-list a.slide').count(), SETTLE)
    .toBeGreaterThan(0)
  // A moment for anything that moves late.
  await new Promise((resolve) => setTimeout(resolve, 500))
}

test.each(['/help', '/link/meet.example/1'])(
  'F03-AC234: Given a signed-in author on %s, When they move to the top page, Then the page moves no more than 0.1 while the slides arrive',
  async (from) => {
    await withPage(ownerSession, async (page, context) => {
      await watchShifts(context)
      await page.goto(`${TEST_ORIGIN}${from}`)
      await waitForHeader(page)
      await page.evaluate(() => ((window as Shifted).__shift = 0))
      await follow(page, 'a.brand')
      await expect.poll(() => path(page), SETTLE).toBe('/')
      await settledHome(page)
      expect(await shifted(page)).toBeLessThanOrEqual(0.1)
    })
  },
  60000,
)

test('F03-AC72: Given an author’s slides that are not public, When they follow the link to them from the slide’s edit page, Then the page is loaded whole, and it sends the form that opens the slides in its frame, once', async () => {
  await withPage(ownerSession, async (page) => {
    await page.goto(`${TEST_ORIGIN}/my/slides/draft`)
    await waitForHeader(page)
    await mark(page)
    const launches: string[] = []
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url().includes('.content.'))
        launches.push(request.url())
    })
    const asked = page.waitForRequest(
      (request) =>
        new URL(request.url()).pathname === '/@owner/draft' &&
        request.isNavigationRequest(),
    )
    await page.locator('a[href*="/@owner/draft?v="]').first().click()
    await asked
    await page.waitForURL(/\/@owner\/draft/)
    // Not moved in the frame: this is another document.
    expect(await page.evaluate(() => (window as Marked).__page)).toBeUndefined()
    await expect.poll(() => launches.length, SETTLE).toBe(1)
    expect(launches[0]).toMatch(/^https:\/\/d-[0-9a-f-]+\.content\.example\//)
    expect(await page.locator('.viewer-notice').count()).toBeGreaterThan(0)
    expect(await page.locator('iframe#deck').getAttribute('name')).toBe(
      'deck-frame',
    )
    await new Promise((resolve) => setTimeout(resolve, 500))
    expect(launches).toHaveLength(1)
  })
}, 60000)

test.each([
  ['/help', true],
  ['/terms', true],
  ['/contact', true],
  // It shows the picture of a slide on another site.
  ['/link/meet.example/1', false],
])(
  'F44-AC58: Given the page %s, When the reader moves within it, to the top page and back, Then the page is loaded whole (%s) unless it may show the images of any site as well, and the move away reuses a compatible stylesheet',
  async (from, whole) => {
    await withPage(ownerSession, async (page) => {
      await page.goto(`${TEST_ORIGIN}${from}`)
      await waitForHeader(page)
      await mark(page)
      // A place within the page has an entry that no page has marked.
      await page.evaluate(() => {
        location.hash = 'somewhere'
      })
      await follow(page, 'a.brand')
      await expect.poll(() => path(page), SETTLE).toBe('/')
      await waitForHeader(page)
      expect((await kept(page)).document).toBe(!whole)
      await expect
        .poll(() => page.locator('.poster a.slide').count(), SETTLE)
        .toBe(2)
      await mark(page)
      const sameSheet = await sharesStylesheet(page, '/terms')
      await follow(page, ".site-footer a[href='/terms']")
      await expect.poll(() => path(page), SETTLE).toBe('/terms')
      expect(await kept(page)).toEqual({
        document: sameSheet,
        header: sameSheet,
        navigations: 1,
      })
    })
  },
  30000,
)

test('Given a document with an older service stylesheet, when following a link to a page with the new stylesheet, then the browser replaces the document', async () => {
  await withPage(null, async (page) => {
    await page.goto(`${TEST_ORIGIN}/help`)
    await mark(page)
    await page.evaluate(() => {
      document.querySelector<HTMLLinkElement>(
        'link[data-service-stylesheet]',
      )!.href = '/components/assets/app.previous.css'
    })
    await follow(page, '.site-footer a[href="/terms"]')
    await page.waitForURL(`${TEST_ORIGIN}/terms`)
    expect((await kept(page)).document).toBe(false)
  })
})
