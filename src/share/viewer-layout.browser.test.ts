import { openTestBrowser } from '../test-open-browser'
import { pastTheWindow } from '../test-past-the-window'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, expect, test } from 'vitest'
import {
  chromium,
  firefox,
  webkit,
  type Browser,
  type Locator,
  type Page,
  type Request as PlaywrightRequest,
} from 'playwright'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { eq } from 'drizzle-orm'
import { deckColours } from '../decks/chosen-colours'
import { frameColors, slideColours } from '../site/design-tokens'
import { rgb } from '../site/test-rgb'
import { keepArticle } from '../articles/store'
import { citations, deployments, uploadFiles } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { addLink } from '../links/store'
import { seedTalkLink } from '../communities/test-communities'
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

/** The browser engine, chosen with BROWSER as the viewer's own test is. */
const engineName = process.env.BROWSER ?? 'chromium'
const engine = { chromium, webkit, firefox }[engineName]
if (!engine) throw new Error(`Unknown BROWSER: ${engineName}`)

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const orm = drizzle(db)
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env

let browser: Browser
let ownerCookie = ''
let deckOrigin = ''

const SLIDES =
  '<!doctype html><title>Slides</title><h1 id="title">Slides</h1><p id="hash"></p>'

async function putSlides(id: string) {
  const key = `${id}/0/lease`
  await platform.env.UPLOADS.put(key, SLIDES)
  await orm.insert(uploadFiles).values({
    deployment_id: id,
    id: '0',
    path: 'index.html',
    size: SLIDES.length,
    sha256: Buffer.from(
      await crypto.subtle.digest('SHA-256', new TextEncoder().encode(SLIDES)),
    ).toString('hex'),
    media_type: 'text/html; charset=utf-8',
    object_key: key,
  })
}

const paragraphs = Array.from({ length: 30 }, (_, index) =>
  `Paragraph ${index + 1} of the article. `.repeat(6),
)

beforeAll(async () => {
  await applyMigrations(db)
  ownerCookie = await signIn(env)
  await signIn(env, 'reader', {
    id: INVITED_ID,
    name: 'A reader with as long a name as fits in fifty',
  })
  // A deck with everything the viewer can show under the slides.
  const talk = await seedPublic(db, 'talk', 1, 'Talk')
  await putSlides(talk)
  deckOrigin = `https://d-${talk}.content.example`
  await orm
    .update(deployments)
    .set({ description: 'What the talk is about.' })
    .where(eq(deployments.id, talk))
  for (const [index, kind] of (
    ['video', 'article', 'other'] as const
  ).entries())
    await addLink(db, {
      deckId: 'talk',
      ownerUserId: OWNER_ID,
      link: {
        kind,
        url: `https://example.com/${index}`,
        title: `Link ${index}`,
      },
      now: 1,
    })
  await seedTalkLink(db, {
    deckId: 'talk',
    url: 'https://nights.connpass.com/event/12/',
    title: 'A night of short talks about what a browser does all day long #12',
  })
  await keepArticle(db, {
    deckId: 'talk',
    status: 'published',
    citations: [],
    now: 5,
    body: [
      '# Notes',
      ...paragraphs.slice(0, 10),
      `${TEST_ORIGIN}/@owner/talk/3`,
      ...paragraphs.slice(10),
    ].join('\n\n'),
  })
  const citing = await seedPublic(db, 'citing', 2, 'Citing deck', INVITED_ID)
  await orm.insert(citations).values({
    deployment_id: citing,
    target_handle: 'owner',
    target_slug: 'talk',
    target_page: 0,
  })
  // A deck with nothing but its slides and its author.
  await seedPublic(db, 'bare', 3, 'Bare')
  // Slides whose article begins with what cannot be cut to a circle.
  await putSlides(await seedPublic(db, 'early', 6, 'Early'))
  await keepArticle(db, {
    deckId: 'early',
    status: 'published',
    citations: [],
    now: 5,
    body: [
      '```\npnpm create slide my-first-talk --template static --with-notes\n```',
      '- One line, and one that is long enough to be broken beside the disc.',
      '| Tool | What it does |\n| --- | --- |\n| dev | Shows it |',
      `${TEST_ORIGIN}/@owner/early/2`,
      '---',
      ...paragraphs.slice(0, 5),
    ].join('\n\n'),
  })
  // A name and a title that need more than one line.
  await seedPublic(
    db,
    'long-title',
    5,
    'A title that is long enough to need three lines beside the disc of its reader, and '.repeat(
      2,
    ),
    INVITED_ID,
  )
  // Slides that are not public: only their author sees them.
  await seedDeck(db, 'draft')
  await seedDeployment(db, 'draft')
  browser = await openTestBrowser(engine)
})
afterAll(async () => {
  await browser?.close()
  await platform.dispose()
})

const isServed = (url: URL) =>
  url.hostname === 'slide.example' || url.hostname.endsWith('.content.example')

async function forwarded(request: PlaywrightRequest) {
  const headers = await request.allHeaders()
  // Miniflare's local asset binding does not recognize the test service origin on
  // the GETs of modules and fonts.
  if (
    /^\/(components|fonts)\//.test(new URL(request.url()).pathname) &&
    request.method() === 'GET'
  )
    delete headers.origin

  return 'sec-fetch-dest' in headers ||
    !request.isNavigationRequest() ||
    !request.frame().parentFrame()
    ? headers
    : { ...headers, 'sec-fetch-dest': 'iframe' }
}

type Options = {
  width?: number
  height?: number
  signedIn?: boolean
  /** Runs before any script of the page, on every load. */
  init?: () => void
}

/** The viewer, answered by the Worker, with what the test needs set first. */
async function openViewer(path: string, options: Options = {}): Promise<Page> {
  const context = await browser.newContext({
    viewport: { width: options.width ?? 1280, height: options.height ?? 800 },
    locale: 'ja-JP',
  })
  if (options.signedIn)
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
  const page = await context.newPage()
  if (options.init) await page.addInitScript(options.init)
  await page.route('**/*', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (!isServed(url)) return route.abort()
    const response = await server.fetch(
      new Request(url, {
        method: request.method(),
        headers: await forwarded(request),
        redirect: 'manual',
      }),
      env,
    )
    await route.fulfill({
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: Buffer.from(await response.arrayBuffer()),
    })
  })
  await page.goto(`${TEST_ORIGIN}${path}`, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(
    () => (window as unknown as { slidePage?: object }).slidePage !== undefined,
  )
  return page
}

const close = (page: Page) => page.context().close()

const box = async (locator: Locator) => {
  const found = await locator.boundingBox()
  if (!found) throw new Error('Not on screen')
  return found
}
const slide = (page: Page) => page.locator('.stage')
const title = (page: Page) => page.locator('.viewer-title')
const author = (page: Page) => page.locator('.viewer-author')
const event = (page: Page) => page.locator('.author-event')
const description = (page: Page) => page.locator('.viewer-description')
const links = (page: Page) => page.locator('.related-links')
const article = (page: Page) => page.locator('[data-viewer-article]')
const cites = (page: Page) => page.locator('[data-reader-lists="cited-by"]')
const approachLists = async (page: Page) => {
  await page.locator('.viewer-lists-anchor').scrollIntoViewIfNeeded()
  await cites(page).locator('.citation-title').first().waitFor()
}
const pageRow = (page: Page) => page.locator('.viewer-nav')
/** The "+" on the face of the author. */
const follow = (page: Page) =>
  author(page).getByRole('link', { name: '@owner をフォローする' })
/** What is done with the slides, beside each other with their author. */
const marks = (page: Page) => [
  author(page).locator('.share-menu > summary'),
  author(page).locator('.more-menu > summary'),
]
/** The note of the reader. */
const note = (page: Page) => page.locator('.sticky-trigger')
/** What is read under the slides, in its order. */
const words = (page: Page) => [
  title(page),
  description(page),
  links(page),
  article(page),
  cites(page),
]

/** The two discs behind the slides, in the window. */
const discs = (page: Page) =>
  page.locator('.slide-discs').evaluate((cell) => {
    const at = cell.getBoundingClientRect()
    return (['::before', '::after'] as const).map((which) => {
      const style = getComputedStyle(cell, which)
      const radius = parseFloat(style.width) / 2
      return {
        x: at.x + parseFloat(style.left) + radius,
        y: at.y + parseFloat(style.top) + radius,
        radius,
        colour: style.backgroundColor,
      }
    })
  })
const near = (one: number, other: number) =>
  expect(Math.abs(one - other), `${one} and ${other}`).toBeLessThan(1)

test.each([
  [1280, 800],
  [1920, 1080],
  // The slides are not a whole number of pixels wide.
  [1214, 713],
])(
  'F03-AC293, F03-AC227: Given a screen of %ix%i, When the viewer opens, Then the slides stand in the middle, whole, between two discs of the same colour, with the row of pages under them',
  async (width, height) => {
    const page = await openViewer('/@owner/talk', { width, height })
    const s = await box(slide(page))
    expect(s.x).toBeGreaterThanOrEqual(140)
    near(s.x, width - s.x - s.width)
    expect(s.width / s.height).toBeCloseTo(16 / 9, 2)
    // What the slides leave of their frame is white, and what is past the stage
    // is cut off.
    const frame = await box(page.locator('.stage > iframe'))
    expect(frame.width).toBeCloseTo(Math.round(frame.width), 2)
    expect(s.width).toBeCloseTo(frame.width, 2)
    const row = await box(pageRow(page))
    expect(row.y).toBeGreaterThanOrEqual(s.y + s.height)
    expect(row.y + row.height).toBeLessThanOrEqual(height)
    const [first, second] = await discs(page)
    const colour = slideColours[deckColours({ id: 'talk', colours: null })]
    for (const [disc, x, y] of [
      [first!, s.x, s.y],
      [second!, s.x + s.width, s.y + s.height],
    ] as const) {
      near(disc.x, x)
      near(disc.y, y)
      near(disc.radius, s.height)
      expect(disc.colour).toBe(rgb(colour))
    }
    expect(await pastTheWindow(page)).toBeLessThanOrEqual(0)
    await close(page)
  },
  30_000,
)

test('F03-AC271, F03-AC294: Given a wide screen, also one that is low for its width, When the viewer opens, Then the author stands on the left disc with the “+” on their face, the event under their name and the marks under that, the right disc has nothing but the note, full screen ends the row of pages, and the outline of the focus is black', async () => {
  const page = await openViewer('/@owner/talk')
  const s = await box(slide(page))
  const face = await box(author(page).locator('.author-face'))
  const name = await box(author(page).getByText('@owner', { exact: true }))
  const plus = await box(follow(page).locator('svg'))
  // On the lower right edge of the face, and no part of the name.
  expect(plus.x).toBeGreaterThan(face.x + face.width / 2)
  expect(plus.x).toBeLessThan(face.x + face.width)
  expect(plus.y).toBeGreaterThan(face.y + face.height / 2)
  expect(plus.y).toBeLessThan(face.y + face.height)
  expect(name.y).toBeGreaterThanOrEqual(plus.y + plus.height)
  const where = await box(event(page).locator('span').last())
  near(where.x, name.x)
  expect(where.y).toBeGreaterThanOrEqual(name.y + name.height)
  const target = await box(follow(page))
  expect([target.width, target.height]).toEqual([44, 44])
  let beside = 0
  for (const mark of marks(page)) {
    await mark.click({ trial: true })
    const m = await box(mark)
    expect(m.y).toBeGreaterThanOrEqual(where.y + where.height)
    expect(m.x).toBeGreaterThanOrEqual(beside)
    expect(Math.min(m.width, m.height)).toBeGreaterThanOrEqual(44)
    beside = m.x + m.width
  }
  for (const part of [face, name, where, target])
    expect(part.x + part.width).toBeLessThanOrEqual(s.x)
  await event(page).click({ trial: true })
  // Also that of the shortest name.
  const smallest = await event(page).evaluate((link) => {
    const words = link.querySelector('span:last-child')!
    const name = words.textContent
    words.textContent = 'A'
    const { width, height } = link.getBoundingClientRect()
    words.textContent = name
    return Math.min(width, height)
  })
  expect(smallest).toBeGreaterThanOrEqual(44)
  expect(beside).toBeLessThanOrEqual(s.x)
  expect((await box(note(page))).x).toBeGreaterThanOrEqual(s.x + s.width)
  const row = await box(pageRow(page))
  const full = await box(page.getByRole('button', { name: '全画面' }))
  near(full.x + full.width, row.x + row.width)
  near(row.x + row.width, s.x + s.width)
  // The outline of the focus is black, to be seen on a disc of any colour.
  await page.keyboard.press('Tab')
  for (const part of [
    page.locator('.site-header .brand'),
    event(page),
    page.getByRole('button', { name: '全画面' }),
    note(page),
  ]) {
    await part.focus()
    expect(
      await part.evaluate((focused) => {
        const { outlineStyle, outlineColor } = getComputedStyle(focused)
        return [outlineStyle, outlineColor]
      }),
    ).toEqual(['solid', 'rgb(0, 0, 0)'])
  }
  // A mark is never filled, also under the pointer.
  await page.getByRole('button', { name: '全画面' }).hover()
  expect(
    await page
      .getByRole('button', { name: '全画面' })
      .evaluate((mark) => getComputedStyle(mark).backgroundColor),
  ).toBe('rgba(0, 0, 0, 0)')
  // All that is written on the disc stays on it.
  const written = [
    page.locator('.brand svg'),
    author(page).locator('.author-face'),
    author(page).getByText('@owner', { exact: true }),
    event(page).locator('span').last(),
    ...marks(page),
  ]
  for (const [width, height] of [
    [1280, 800],
    [800, 700],
    [1100, 490],
    [1920, 500],
    [1920, 700],
    [3440, 1000],
  ] as const) {
    await page.setViewportSize({ width, height })
    const [disc] = await discs(page)
    for (const part of written) {
      const { x, y, width: w, height: h } = await box(part)
      for (const [atX, atY] of [
        [x, y],
        [x + w, y],
        [x, y + h],
        [x + w, y + h],
      ] as const)
        expect(
          Math.hypot(atX - disc.x, atY - disc.y),
          `${part} at ${width}x${height}`,
        ).toBeLessThan(disc.radius)
    }
  }
  // Where the slides are smallest. An address shows once it could not be copied.
  for (const [width, height] of [
    [761, 700],
    [1100, 490],
    [1280, 640],
  ] as const) {
    await page.setViewportSize({ width, height })
    for (const mark of marks(page)) {
      await mark.click()
      const menu = page.locator('.viewer-actions details[open] .menu-items')
      await menu.locator('[hidden]').evaluateAll((waiting) => {
        for (const item of waiting) (item as HTMLElement).hidden = false
      })
      // The slides end with a line of their own, which no menu may lie under.
      const under = await menu.evaluate((element) => {
        const { left, right, top, bottom } = element.getBoundingClientRect()
        const hidden: number[] = []
        for (let y = Math.ceil(top) + 12; y < bottom - 12; y += 1)
          if (
            !element.contains(document.elementFromPoint((left + right) / 2, y))
          )
            hidden.push(y)
        return hidden
      })
      expect(under, `${mark} at ${width}x${height}`).toEqual([])
      const m = await box(menu)
      expect(m.y, `${mark} at ${width}x${height}`).toBeGreaterThanOrEqual(0)
      expect(m.x).toBeGreaterThanOrEqual(0)
      expect(m.y + m.height).toBeLessThanOrEqual(height)
      await page.keyboard.press('Escape')
      await expect.poll(() => menu.count()).toBe(0)
    }
  }
  await close(page)
}, 30_000)

test('F03-AC272, F03-AC274: Given a screen that is not wide, When the viewer opens, Then the slides go from edge to edge, the row above them begins with the author, with the event under the name, and ends with the marks, and neither a long name nor a long event moves the slides', async () => {
  const page = await openViewer('/@owner/talk', { width: 375 })
  for (const [width, height] of [
    [375, 800],
    [320, 640],
    [760, 1000],
    [820, 1180],
    [844, 390],
  ] as const) {
    await page.setViewportSize({ width, height })
    await expect.poll(async () => (await box(slide(page))).width).toBe(width)
    const s = await box(slide(page))
    expect(s.x).toBe(0)
    const who = await box(author(page).locator('.author-link'))
    let beside = who.x + who.width
    for (const part of [
      author(page).locator('.author-link'),
      event(page),
      ...marks(page),
    ]) {
      const p = await box(part)
      expect(p.y + p.height).toBeLessThanOrEqual(s.y)
    }
    for (const mark of marks(page)) {
      const m = await box(mark)
      expect(m.x, `${width}px`).toBeGreaterThanOrEqual(beside - 1)
      expect([m.width, m.height]).toEqual([44, 44])
      beside = m.x + m.width
    }
    // The dots end where the row of pages does.
    const row = await box(pageRow(page))
    expect(Math.abs(beside - 10 - (row.x + row.width))).toBeLessThan(1)
    // On a phone the row ends with vertical reading, elsewhere with full screen.
    const last = page.getByRole('button', {
      name: width <= 760 ? '縦読み' : '全画面',
      exact: true,
    })
    near((await box(last)).x + (await box(last)).width, row.x + row.width)
    // Nothing lies over a mark; the press may scroll to it.
    for (const mark of [follow(page), event(page), ...marks(page), note(page)])
      await mark.click({ trial: true })
    await page.evaluate(() => window.scrollTo(0, 0))
  }
  // What is too long ends in dots, and nothing moves for it.
  await page.setViewportSize({ width: 320, height: 640 })
  const slides = await box(slide(page))
  const lines = (words: Locator) =>
    words.evaluate((name) => {
      name.textContent = 'A name that goes on. '.repeat(6)
      const one = Number.parseFloat(getComputedStyle(name).lineHeight)
      return [name.clientHeight / one, name.scrollHeight / one].map(Math.round)
    })
  const name = author(page).locator('.author-link > span:last-child')
  for (const words of [name, event(page).locator('span').last()]) {
    const [shown, all] = await lines(words)
    expect(shown).toBe(1)
    expect(all).toBeGreaterThan(1)
  }
  near((await box(name)).x, (await box(event(page))).x)
  // With no event the name may take the room of both.
  await event(page).evaluate((element) => element.remove())
  expect((await lines(name))[0]).toBe(2)
  const face = await box(author(page).locator('.author-face'))
  expect((await box(author(page))).height).toBe(face.height)
  expect(await box(slide(page))).toEqual(slides)
  const plus = await box(follow(page).locator('svg'))
  near(plus.x + plus.width / 2, face.x + face.width - 8)
  near(plus.y + plus.height / 2, face.y + face.height - 10)
  await close(page)
}, 30_000)

type Box = Awaited<ReturnType<typeof box>>
/** Where the slides stand on a screen that is not wide. */
const stands = {
  middle: (s: Box, height: number) => near(s.y + s.height / 2, height / 2),
  // The disc of the author begins at the upper edge of the window, and the middle of it
  // is lower.
  whole: (s: Box, height: number) => {
    near(s.y, s.height)
    expect(s.y + s.height / 2).toBeLessThan(height / 2)
  },
  // Its upper edge is cut off, and it is as wide there as the logo with its name.
  named: (s: Box, height: number) => {
    near(s.y, 0.8 * s.height)
    expect(s.y + s.height / 2).toBeLessThan(height / 2)
  },
  // Under the header and the author, who would not have their room in the middle.
  low: (s: Box, height: number) => {
    near(s.y, 148)
    expect(s.y + s.height / 2).toBeGreaterThan(height / 2)
  },
}

test('F03-AC281, F03-AC236, F03-AC294: Given a screen that is not wide, When the viewer opens, Then the slides stand in the middle of the window, no farther down than leaves the disc of their author whole, also under a band, and the logo is on that disc', async () => {
  const page = await openViewer('/@owner/talk', { width: 402, height: 714 })
  const logo = page.locator('.site-header .brand')
  // As the author's own page has it (F03-AC236): two lines on a phone.
  const band = page.locator('.page > .viewer-notice')
  const addBand = () =>
    page
      .locator('.slide-page')
      .evaluate((part) =>
        part.insertAdjacentHTML(
          'beforebegin',
          '<div class="viewer-notice"><p>いま見ているのは、まだ公開していない新しい版です。</p><form><button type="button">公開する</button></form></div>',
        ),
      )
  for (const [width, height, where, hasRoom] of [
    [402, 714, 'whole', true],
    [320, 568, 'whole', false],
    [440, 956, 'whole', true],
    [375, 553, 'middle', false],
    [760, 1000, 'middle', true],
    [820, 1180, 'middle', true],
    [800, 1280, 'named', true],
    [844, 390, 'low', false],
    [600, 480, 'low', false],
  ] as const) {
    await page.setViewportSize({ width, height })
    await expect.poll(async () => (await box(slide(page))).width).toBe(width)
    const s = await box(slide(page))
    expect(s.y).toBe(Math.round(s.y))
    stands[where](s, height)
    const [disc] = await discs(page)
    const l = await box(logo)
    for (const x of [l.x, l.x + l.width])
      expect(
        Math.hypot(x - disc!.x, l.y - disc!.y),
        `${width}px: the logo`,
      ).toBeLessThanOrEqual(disc!.radius)
    // A band takes its place from the room over the author, where there is enough.
    await addBand()
    const b = await box(band)
    expect(b.y + b.height).toBeLessThanOrEqual((await box(author(page))).y)
    const { y } = await box(slide(page))
    expect(y === s.y, `${width}px: the slides stay under a band`).toBe(hasRoom)
    await band.evaluate((part) => part.remove())
  }
  // Black on any disc, and on the white beside it: nothing has to lie behind it.
  expect(
    await logo.evaluate((mark) => [
      getComputedStyle(mark).color,
      getComputedStyle(mark.closest('header')!).backgroundColor,
    ]),
  ).toEqual(['rgb(0, 0, 0)', 'rgba(0, 0, 0, 0)'])
  // The band is black itself: in it the outline of the focus is not (F03-AC294).
  await addBand()
  await page.keyboard.press('Tab')
  await band.getByRole('button').focus()
  expect(
    await band
      .getByRole('button')
      .evaluate((focused) => getComputedStyle(focused).outlineColor),
  ).toBe(rgb(frameColors.ring))
  await close(page)
}, 30_000)

test('F03-AC285: Given a screen that is not wide, When the viewer opens, Then nothing is seen under the title until its reader reads on, and all of it from then on', async () => {
  const parts = [
    '.viewer-title',
    '.slide-about',
    '.slide-lists',
    '.site-footer',
  ]
  const all = parts.map(() => 1)
  const slidesAlone = [1, 0, 0, 0]
  const seen = (page: Page) =>
    page.evaluate(
      (parts) =>
        parts.map((part) =>
          Number(getComputedStyle(document.querySelector(part)!).opacity),
        ),
      parts,
    )
  const moveTo = (page: Page, top: number) =>
    page.evaluate((top) => window.scrollTo({ top, behavior: 'instant' }), top)
  const link = (page: Page) => links(page).getByRole('link').first()
  const phone = { width: 402, height: 714 }

  const page = await openViewer('/@owner/talk', phone)
  expect(await seen(page)).toEqual(slidesAlone)
  await moveTo(page, 40)
  await expect.poll(() => seen(page)).toEqual(all)
  await moveTo(page, 0)
  await page.waitForFunction(() => scrollY === 0)
  expect(await seen(page)).toEqual(all)

  // What cannot be seen yet is not pressed.
  await page.reload()
  const { x, y, width, height } = await box(link(page))
  const middle = [x + width / 2, y + height / 2] as const
  expect(
    await page.evaluate(
      (at) => document.elementFromPoint(...at)?.closest('.slide-about'),
      middle,
    ),
  ).toBe(null)
  await page.mouse.click(...middle)
  expect(await seen(page)).toEqual(slidesAlone)
  await page.reload()
  await link(page).focus()
  await expect.poll(() => seen(page)).toEqual(all)

  // However little there is on it, the page can be moved so far.
  await page.setViewportSize({ width: 402, height: 6000 })
  await page.reload()
  expect(await seen(page)).toEqual(slidesAlone)
  await moveTo(page, 6000)
  await expect.poll(() => seen(page)).toEqual(all)
  expect(await page.evaluate(() => scrollY)).toBeGreaterThanOrEqual(16)
  await moveTo(page, 0)

  // On paper, and on a wide screen, it is all there.
  await page.setViewportSize(phone)
  await page.reload()
  await page.emulateMedia({ media: 'print' })
  await expect.poll(() => seen(page)).toEqual(all)
  await page.emulateMedia({ media: 'screen' })
  await expect.poll(() => seen(page)).toEqual(slidesAlone)
  await page.setViewportSize({ width: 1280, height: 800 })
  await expect.poll(() => seen(page)).toEqual(all)
  await close(page)
}, 60_000)

test('F48-AC150, F48-AC151: Given screens of several sizes, When the viewer opens, Then the button of the note is a circle on the lower right of the window, or under the pages where the window is full of slides, covers neither of them, nor do the words beside it, and goes while the slides are out of the window', async () => {
  const page = await openViewer('/@owner/talk')
  const button = page.locator('.viewer-note')
  const apart = async (width: number, height: number) => {
    const b = await box(note(page))
    // What it says to one who points at it, at the longest: with a key.
    const { y } = await box(note(page).locator('.tooltip'))
    const said = { x: b.x - 200, y }
    for (const part of [slide(page), pageRow(page)]) {
      const p = await box(part)
      for (const { x, y } of [b, said])
        expect(
          x >= p.x + p.width || y >= p.y + p.height,
          `${width}x${height}`,
        ).toBe(true)
    }
    return b
  }
  for (const [width, height, size, right, bottom] of [
    [1280, 720, 72, 28, 26],
    [1280, 640, 72, 28, 26],
    [1366, 768, 72, 28, 26],
    [1512, 860, 72, 28, 26],
    [1000, 600, 72, 28, 26],
    [1920, 950, 72, 28, 26],
    [1920, 500, 72, 28, 26],
    [761, 700, 72, 28, 26],
    [820, 1180, 66, 16, 16],
    [760, 711, 66, 16, 16],
    [600, 621, 66, 16, 16],
    [430, 525, 66, 16, 16],
    [390, 664, 66, 16, 16],
    [320, 568, 66, 16, 16],
  ] as const) {
    await page.setViewportSize({ width, height })
    expect(await apart(width, height), `${width}x${height}`).toEqual({
      x: width - right - size,
      y: height - bottom - size,
      width: size,
      height: size,
    })
  }
  expect(
    await note(page).evaluate((mark) => getComputedStyle(mark).borderRadius),
  ).toBe('9999px')
  for (const [width, height] of [
    [844, 390],
    [667, 375],
    [760, 710],
    [600, 620],
    [430, 524],
  ] as const) {
    await page.setViewportSize({ width, height })
    const b = await apart(width, height)
    const row = await box(pageRow(page))
    near(b.x + b.width, row.x + row.width)
    expect(b.y - row.y - row.height).toBeLessThan(40)
    await note(page).click({ trial: true })
    await page.evaluate(() => window.scrollTo(0, 0))
  }
  // Where it floats it would lie over the words that are read there.
  await page.setViewportSize({ width: 390, height: 664 })
  await expect.poll(() => button.isVisible()).toBe(true)
  await article(page).scrollIntoViewIfNeeded()
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await expect.poll(() => button.isVisible()).toBe(false)
  // The names and the titles of the lists go by under it.
  await approachLists(page)
  await page.evaluate(() => window.scrollTo(0, 0))
  await expect.poll(() => button.isVisible()).toBe(true)
  const pressed = await note(page).evaluate((button) => {
    const { left, top, width, height } = button.getBoundingClientRect()
    // Where they reach to: they end before its middle.
    const [x, y] = [left + width / 4, top + height / 2]
    const parts = document.querySelectorAll('.slide-by, .citation-title')
    return [...parts].map((part) => {
      const at = part.getBoundingClientRect()
      window.scrollBy(0, at.top + at.height / 2 - y)
      const passes = document.elementsFromPoint(x, y).includes(part)
      return [passes, button.contains(document.elementFromPoint(x, y))]
    })
  })
  expect(pressed).toEqual([
    [true, true],
    [true, true],
  ])
  // On a page that does not scroll it leaves the last links free as well.
  const short = await openViewer('/@owner/bare', { width: 390 })
  for (const width of [390, 320]) {
    await short.setViewportSize({ width, height: 800 })
    await short.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    const b = await box(note(short))
    const links = await short.locator('.site-footer a').all()
    expect(links.length).toBeGreaterThan(3)
    for (const link of links) {
      const l = await box(link)
      expect(l.x + l.width <= b.x || l.y + l.height <= b.y).toBe(true)
    }
  }
  await close(short)
  await close(page)
}, 30_000)

test('F03-AC273, F03-AC239, F03-AC302: Given slides with all that can stand under them, When the viewer is wide and when it is narrow, Then the words are one column from the left edge of the slides, in one order, and the lists come last, where each author stands on the corner of their slide', async () => {
  const page = await openViewer('/@owner/talk')
  await approachLists(page)
  for (const width of [1280, 700]) {
    await page.setViewportSize({ width, height: 800 })
    await expect
      .poll(async () => (await box(slide(page))).x === 0)
      .toBe(width === 700)
    const s = await box(slide(page))
    const left = s.x || 18
    let below = s.y + s.height
    for (const part of words(page)) {
      const b = await box(part)
      near(b.x, left)
      expect(b.y).toBeGreaterThanOrEqual(below - 1)
      below = b.y + b.height
    }
    for (const part of words(page).slice(0, -1))
      expect((await box(part)).width).toBeLessThan(721)

    const card = cites(page).locator('.citation-row').first()
    const [cover, face, name, title] = await Promise.all(
      ['.deck-cover', '.cover-author', '.slide-by', '.citation-title'].map(
        (part) => box(card.locator(part)),
      ),
    )
    near(face!.x, left)
    near(face!.x + face!.width / 2, cover!.x)
    near(face!.y + face!.height / 2, cover!.y)
    expect(name!.x).toBeGreaterThan(face!.x + face!.width)
    near(name!.y + name!.height, cover!.y)
    expect(title!.y).toBeGreaterThan(cover!.y + cover!.height)
  }
  await close(page)
}, 30_000)

/** Lines, and boxes that are not cut to a circle, with a corner on the reader's disc. */
const onTheDisc = (page: Page) =>
  page.locator('.slide-words').evaluate((column) => {
    const cell = document.querySelector('.slide-discs')!
    const at = cell.getBoundingClientRect()
    const style = getComputedStyle(cell, '::after')
    const radius = parseFloat(style.width) / 2
    const x = at.x + parseFloat(style.left) + radius
    const y = at.y + parseFloat(style.top) + radius
    const seen: string[] = []
    const check = (what: string, box: DOMRect) => {
      if (box.width === 0 || box.height === 0) return seen.push(`empty ${what}`)
      // The point of the box that is nearest to the centre of the disc.
      const dx = x - Math.min(Math.max(x, box.left), box.right)
      const dy = y - Math.min(Math.max(y, box.top), box.bottom)
      if (Math.hypot(dx, dy) < radius) seen.push(what)
    }
    const walker = document.createTreeWalker(column, NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) {
      const node = walker.currentNode as Text
      const parent = node.parentElement!
      if (!node.data.trim() || parent.closest('pre, table')) continue
      if (parent.getClientRects().length === 0) continue
      const range = document.createRange()
      range.selectNodeContents(node)
      for (const box of range.getClientRects())
        check(node.data.slice(0, 24), box)
    }
    for (const box of column.querySelectorAll(
      'pre, table, hr, .article-embed-caption',
    ))
      check(box.className || box.tagName, box.getBoundingClientRect())
    return seen
  })

test('F03-AC273, F03-AC229: Given an article that begins with code, a table and a page of the slides, When it stands beside the disc, Then every line and every box keeps off it, and the page alone lies over it, as wide as the column', async () => {
  const page = await openViewer('/@owner/early')
  const image = page.locator('.article-embed-link')
  for (const width of [1280, 1920, 375, 320]) {
    await page.setViewportSize({ width, height: 800 })
    await expect
      .poll(() => onTheDisc(page), { message: `${width}px` })
      .toEqual([])
    const narrowest = await page
      .locator('.slide-words :is(pre, table)')
      .evaluateAll((boxes) =>
        Math.min(...boxes.map((box) => box.getBoundingClientRect().width)),
      )
    expect(narrowest, `${width}px`).toBeGreaterThanOrEqual(120)
    const column = await box(page.locator('.slide-words'))
    const shown = await box(image)
    near(shown.width, Math.min(column.width, 720))
    // On a phone the marks are on the disc, so it stands below them.
    if (width < 760) {
      const [, disc] = await discs(page)
      expect(shown.y).toBeGreaterThanOrEqual(disc!.y + disc!.radius)
    }
  }
  await close(page)
}, 30_000)

test('F03-AC293, F03-AC295: Given a band over the slides, or an author with a long name in a low window, When the viewer is seen, Then the discs still stand on two corners of the slides, and the name can be read past its disc', async () => {
  const page = await openViewer('/@reader/long-title')
  const onItsCorners = async () => {
    const deck = await box(page.locator('iframe#deck'))
    const [first, second] = await discs(page)
    near(first!.x, deck.x)
    near(first!.y, deck.y)
    near(second!.x, deck.x + deck.width)
    near(second!.y, deck.y + deck.height)
    near(second!.radius, deck.height)
  }
  await onItsCorners()
  await page.setViewportSize({ width: 1000, height: 490 })
  await onItsCorners()
  // What of the name goes on past its disc is black on white, as it is on the disc.
  const said = author(page).locator(
    '.author-link > span:last-child, :scope > .viewer-actions',
  )
  expect(
    await said.evaluateAll((words) =>
      words.map((word) => {
        const { color, backgroundColor } = getComputedStyle(word)
        return [color, backgroundColor]
      }),
    ),
  ).toEqual(Array(2).fill(['rgb(0, 0, 0)', 'rgba(0, 0, 0, 0)']))
  // Such a band stands there while a version kept by the browser is read.
  await page.locator('.stage').evaluate((stage) => {
    stage.insertAdjacentHTML('afterbegin', '<p>Kept</p>')
  })
  await onItsCorners()
  await close(page)
}, 30_000)

test.each(['ja', 'en'])(
  'F03-AC270: Given a long name and a long title, When the viewer is read in %s on narrow and wide screens, Then nothing runs past the screen and neither is cut',
  async (lang) => {
    const page = await openViewer(`/@reader/long-title?lang=${lang}`)
    for (const width of [320, 390, 1280, 1920]) {
      await page.setViewportSize({ width, height: 800 })
      expect(await pastTheWindow(page), `${width}px`).toBeLessThanOrEqual(0)
      const cut = await page
        .locator(
          '.viewer-author .author-link > span:last-child, .viewer-title h1',
        )
        .evaluateAll((parts) =>
          parts
            .filter((part) => {
              const range = document.createRange()
              range.selectNodeContents(part)
              const box = range.getBoundingClientRect()
              return (
                part.scrollWidth > part.clientWidth + 1 ||
                box.left < 0 ||
                box.right > innerWidth
              )
            })
            .map((part) => part.textContent),
        )
      expect(cut, `${width}px`).toEqual([])
    }
    // F03-AC262: on a phone the title goes along the disc phrase by phrase.
    await page.setViewportSize({ width: 390, height: 800 })
    const linesOf = (title: string) =>
      page.locator('.viewer-title h1').evaluate(async (heading, title) => {
        heading.textContent = title
        await document.fonts.ready
        const text = heading.firstChild!
        const lines: string[] = []
        let last = -1
        for (let at = 0; at < title.length; at++) {
          const range = document.createRange()
          range.setStart(text, at)
          range.setEnd(text, at + 1)
          const { top } = range.getBoundingClientRect()
          if (Math.abs(top - last) > 8) lines.push('')
          last = top
          lines[lines.length - 1] += title[at]
        }
        return lines
      }, title)
    const alongTheDisc = async (...titles: string[][]) => {
      for (const lines of titles) {
        const seen = await linesOf(lines.join(''))
        // A page in English does not know the phrases of Japanese.
        if (engineName === 'chromium' && lang === 'ja')
          expect(seen).toEqual(lines)
        expect(seen.filter((line) => /^[ーャュョッ、。]/.test(line))).toEqual(
          [],
        )
      }
    }
    const short = [
      ['猫の首輪に、', '加速度センサー'],
      ['正規表現で、', '俳句を探す'],
    ]
    await alongTheDisc(...short, ['レコードの', '針音を', 'シミュレートする'])
    // A slide on another site has no row of pages, so its words begin higher up,
    // where the disc leaves less room.
    await page.locator('.viewer-nav').evaluate((nav) => nav.remove())
    await alongTheDisc(...short)
    await close(page)
  },
  30_000,
)

test.skipIf(engineName === 'webkit')(
  'F03-AC282, F03-AC236: Given slides only their author may open, When the author opens them, Then the band moves nothing on a wide screen and stands under the header elsewhere, and “edit” stands with their name, with no “+”',
  async () => {
    const read = await openViewer('/@owner/bare', { signedIn: true })
    const usual = await box(slide(read))
    await close(read)
    const page = await openViewer('/@owner/draft', { signedIn: true })
    const notice = page.locator('.viewer-notice').first()
    const edit = author(page).getByRole('link', { name: '編集する' })
    await expect.poll(() => notice.isVisible()).toBe(true)
    expect(await box(slide(page))).toEqual(usual)
    const wide = await box(notice)
    expect(wide.y).toBeGreaterThanOrEqual(0)
    expect(wide.y + wide.height).toBeLessThanOrEqual(usual.y)
    near(wide.x, 1280 - wide.x - wide.width)
    expect((await box(edit)).x + (await box(edit)).width).toBeLessThanOrEqual(
      usual.x,
    )
    expect(await author(page).locator('.plus').count()).toBe(0)
    const apart = async (one: Locator, other: Locator) => {
      const [a, b] = [await box(one), await box(other)]
      return (
        a.x + a.width <= b.x ||
        b.x + b.width <= a.x ||
        a.y + a.height <= b.y ||
        b.y + b.height <= a.y
      )
    }
    for (const [width, height] of [
      [761, 700],
      [1000, 700],
      [1100, 700],
      [1920, 500],
      [1280, 800],
    ] as const) {
      await page.setViewportSize({ width, height })
      expect((await box(notice)).y).toBeGreaterThanOrEqual(0)
      for (const part of ['.brand', '.account', '.stage'])
        expect(
          await apart(notice, page.locator(part).first()),
          `${part} at ${width}x${height}`,
        ).toBe(true)
    }
    // Why the slides do not show, when they do not, is no part of the band.
    const why = page.locator('[data-owner-preview]')
    await why.evaluate((element) => {
      for (const part of [element, element.querySelector('p')!])
        part.toggleAttribute('hidden', false)
    })
    expect(await apart(notice, why)).toBe(true)
    expect(await apart(why, slide(page))).toBe(true)
    await why.evaluate((element) => element.toggleAttribute('hidden', true))
    await page.setViewportSize({ width: 375, height: 800 })
    await expect.poll(async () => (await box(slide(page))).x).toBe(0)
    const narrow = await box(notice)
    const header = await box(page.locator('.site-header'))
    const who = await box(author(page))
    expect(narrow.y).toBeGreaterThanOrEqual(header.y + header.height)
    expect(narrow.y + narrow.height).toBeLessThanOrEqual(who.y)
    // Slides that are not public yet have nothing to share beside it.
    near((await box(edit)).x + (await box(edit)).width, who.x + who.width)
    expect(await pastTheWindow(page)).toBeLessThanOrEqual(0)
    // Once they are public the author sees what a reader does, with the way to edit
    // them in the menu. On the narrowest phone too a short name keeps to one line, and
    // the slides stand where their cover from a list comes to (F53-AC4).
    const [own, visited] = [
      await openViewer('/@owner/bare', { signedIn: true, width: 320 }),
      await openViewer('/@owner/bare', { width: 320 }),
    ]
    for (const one of [own, visited])
      await author(one)
        .locator('.author-link > span:last-child')
        .evaluate((name) => {
          name.textContent = '山田太郎'
        })
    expect(await box(slide(own))).toEqual(await box(slide(visited)))
    const editing = author(own).getByRole('link', { name: '編集する' })
    expect(await editing.count()).toBe(0)
    for (const [n, mark] of marks(own).entries())
      expect(await box(mark)).toEqual(await box(marks(visited)[n]!))
    await marks(own)[1]!.click()
    await editing.click({ trial: true })
    for (const one of [own, visited]) await close(one)
    await close(page)
  },
  30_000,
)

test('F03-AC117: Given slides with links and an article, When the viewer opens, Then the article follows the links with a name to hear and no heading to see', async () => {
  const page = await openViewer('/@owner/talk', { width: 375 })
  const headings = await page.locator('main h2').allInnerTexts()
  expect(headings).not.toContain('記事')
  expect(await article(page).locator('h2').count()).toBe(0)
  expect(await article(page).getAttribute('aria-label')).toBe('記事')
  const linksBox = await box(links(page))
  const articleBox = await box(article(page))
  const gap = articleBox.y - (linksBox.y + linksBox.height)
  expect(gap).toBeGreaterThanOrEqual(0)
  expect(gap).toBeLessThan(60)
  await close(page)
}, 30_000)

test('F03-AC131: Given the viewer, When it opens, Then there is no layout button or menu, and nothing is kept in the browser', async () => {
  const page = await openViewer('/@owner/talk')
  expect(
    // The sticky note's own ⋯ menu (F48-AC76) and the fullscreen ⋯ menu (F49-AC53) are not layout menus.
    await page
      .locator(
        '[role="menu"]:not(.note-menu):not(.fullscreen-menu), [role="menuitemradio"]',
      )
      .count(),
  ).toBe(0)
  expect(await page.getByRole('button', { name: /レイアウト/ }).count()).toBe(0)
  expect(
    await page.evaluate(() => Object.keys(localStorage).join(',')),
  ).not.toContain('layout')
  await close(page)
}, 30_000)

test('F03-AC136: Given slides with no links, article or citations, When the viewer is narrow or wide, Then no empty part shows and nothing runs past the screen', async () => {
  const page = await openViewer('/@owner/bare', { width: 375 })
  const emptyParts = page.locator(
    '.related-links, [data-viewer-article], .citations, .viewer-layout h2, main h2:visible',
  )
  for (const width of [375, 1280, 1920]) {
    await page.setViewportSize({ width, height: 800 })
    expect(await emptyParts.count(), `${width}px`).toBe(0)
    expect(await author(page).isVisible(), `${width}px`).toBe(true)
    expect(await pastTheWindow(page), `${width}px`).toBeLessThanOrEqual(0)
    const above = await page
      .locator('.slide-lists')
      .evaluate((lists) => getComputedStyle(lists).marginTop)
    expect(above, `${width}px`).toBe('0px')
  }
  await close(page)
}, 30_000)

test.each([375, 1280])(
  'F03-AC229, F03-AC243: Given %ipx, When the viewer opens, Then the slides are 16:9, and pressing the article’s page 3 moves the slides to page 3',
  async (width) => {
    const page = await openViewer('/@owner/talk', { width, height: 1000 })
    const frame = await box(page.locator('#deck'))
    expect(frame.width / frame.height).toBeCloseTo(16 / 9, 2)
    await expect
      .poll(() => page.frames().some((f) => f.url().startsWith(deckOrigin)))
      .toBe(true)
    const link = page.getByRole('link', { name: 'スライドの 3 ページへ移る' })
    await link.scrollIntoViewIfNeeded()
    await link.click()
    await expect
      .poll(() =>
        page
          .frames()
          .find((f) => f.url().startsWith(deckOrigin))
          ?.url(),
      )
      .toBe(`${deckOrigin}/#3`)
    // The slides tell their page, and the address follows (F03-AC143).
    await expect.poll(() => new URL(page.url()).pathname).toBe('/@owner/talk/3')
    await close(page)
  },
  30_000,
)

test('F03-AC244: Given the viewer’s policy, When it is opened, Then no script or style is blocked and the page has no inline scripts', async () => {
  const page = await openViewer('/@owner/talk', {
    init: () => {
      document.addEventListener('securitypolicyviolation', (event) =>
        ((window as unknown as { __csp: string[] }).__csp ??= []).push(
          event.violatedDirective,
        ),
      )
    },
  })
  expect(
    await page.evaluate(
      () => (window as unknown as { __csp?: string[] }).__csp ?? [],
    ),
  ).toEqual([])
  expect(await page.content()).not.toMatch(/<script(?![^>]*\ssrc=)[^>]*>/)
  await close(page)
}, 30_000)

test('Given a long article on a phone, its lists are read once on approach and never when leaving at the top', async () => {
  const page = await openViewer('/@owner/talk', { width: 375 })
  const reads = () =>
    page.evaluate(
      () =>
        performance
          .getEntriesByType('resource')
          .filter((entry) =>
            new URL(entry.name).pathname.startsWith('/api/viewer-lists/'),
          ).length,
    )
  expect(await reads()).toBe(0)
  await page.goto(TEST_ORIGIN + '/terms')
  await page.goto(TEST_ORIGIN + '/@owner/talk')
  expect(await reads()).toBe(0)
  await approachLists(page)
  expect(await reads()).toBe(1)
  await page.evaluate(() => window.scrollTo(0, 0))
  await approachLists(page)
  expect(await reads()).toBe(1)
  await close(page)
}, 30000)

test('Given a failed supplemental read, the article stays visible and the empty columns have no headings', async () => {
  const page = await openViewer('/@owner/talk', { width: 375 })
  await page.route('**/api/viewer-lists/**', (route) =>
    route.fulfill({ status: 503, body: '' }),
  )
  const finished = page.waitForResponse((response) =>
    response.url().includes('/api/viewer-lists/'),
  )
  await page.locator('.viewer-lists-anchor').scrollIntoViewIfNeeded()
  expect((await finished).status()).toBe(503)
  expect(await article(page).innerText()).toContain('Notes')
  expect(await page.locator('[data-reader-lists] h2').count()).toBe(0)
  await close(page)
}, 30000)

test('Given a restored document, lists hidden while away cannot return from its previous read', async () => {
  const page = await openViewer('/@owner/talk', { width: 375 })
  await approachLists(page)
  await page.route('**/api/viewer-lists/**', (route) =>
    route.fulfill({ status: 404, body: '' }),
  )
  const rechecked = page.waitForResponse((response) =>
    response.url().includes('/api/viewer-lists/'),
  )
  await page.evaluate(() => {
    window.dispatchEvent(
      new PageTransitionEvent('pagehide', { persisted: true }),
    )
    window.dispatchEvent(
      new PageTransitionEvent('pageshow', { persisted: true }),
    )
  })
  expect((await rechecked).status()).toBe(404)
  expect(await cites(page).locator('.citation-title').count()).toBe(0)
  expect(await article(page).innerText()).toContain('Notes')
  await close(page)
}, 30000)
