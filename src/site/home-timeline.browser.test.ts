import { createServer } from 'node:http'
import { buffer } from 'node:stream/consumers'
import type { AddressInfo } from 'node:net'
import { openTestBrowser } from '../test-open-browser'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import type { Browser, Page } from 'playwright'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { HOME_SSR_CARDS, HOME_TIMELINE_FIRST } from './home-timeline'
import type { HomeDiscover } from './home-discover'
import { followCommunity, unfollowCommunity } from '../communities/follow-store'
import {
  resetCommunities,
  seedCommunity,
  seedTalkLink,
} from '../communities/test-communities'
import { coverShotPath } from '../covers/shot'
import { accounts, decks, deployments } from '../db/schema'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { applyMigrations } from '../db/test-migrations'
import { follow } from '../follows/store'
import {
  emailOf,
  lastCode,
  OWNER_ID,
  resetTables,
  seedDeployment,
  seedPerson,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'

// The page is public/index.html from `pnpm build`; CI builds before testing.
const platform = await getPlatformProxy<Env>({ persist: false })
const database = platform.env.DB
const env = testEnv(platform.env)
const BOB = '2'
const CAROL = '3'

let browser: Browser
let owner = ''
beforeAll(async () => {
  await applyMigrations(database)
  browser = await openTestBrowser()
}, 60_000)
beforeEach(async () => {
  await resetTables(database)
  await resetCommunities(database)
  // Signing in records the handle "owner", who owns the seeded slides.
  owner = await signIn(env)
  await signIn(env, 'bob', { id: BOB })
  await drizzle(database)
    .insert(accounts)
    .values({ user_id: CAROL, handle: 'carol', created_at: 5 })
}, 60_000)
afterAll(async () => {
  await browser?.close()
  await platform.dispose()
}, 60_000)

type Options = {
  cookie?: string
  width?: number
  /** How many requests for more cards fail before they are answered. */
  failMore?: number
  /**
   * Holds the answer to the first request for the "following" list until
   * this promise settles, so a follow can be saved while it is on its way.
   */
  holdFollowing?: Promise<void>
  followingHeld?: () => void
  beforeNavigation?: (page: Page) => Promise<void>
  beforeContinuation?: () => Promise<void>
  /** Holds the font files, and so the load event, until this settles. */
  faces?: Promise<void>
  requests?: string[]
}

/** Opens the top page, answering its requests with the Worker. */
async function openTop(options: Options = {}) {
  const page = await browser.newPage({
    viewport: { width: options.width ?? 1280, height: 900 },
  })
  let failures = options.failMore ?? 0
  let held = options.holdFollowing
  let firstContinuation = options.beforeContinuation
  let gotSlides: (cards: unknown[]) => void = () => {}
  const firstSlides = new Promise<unknown[]>((resolve) => {
    gotSlides = resolve
  })
  page.on('response', async (response) => {
    const url = new URL(response.url())
    if (url.pathname === '/api/public/slides' && response.ok())
      gotSlides(await response.json())
  })
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== TEST_ORIGIN) return route.abort()
    options.requests?.push(url.pathname + url.search)
    if (url.pathname.startsWith('/fonts/')) await options.faces
    if (url.pathname === '/api/public/slides' && firstContinuation) {
      const first = firstContinuation
      firstContinuation = undefined
      await first()
    }
    if (url.searchParams.get('limit') === '101' && failures > 0) {
      failures--
      return route.fulfill({ status: 500, body: '{}' })
    }
    if (held && url.pathname === '/api/home/following-slides') {
      const release = held
      held = undefined
      // The answer is read now, so it is the list before the follow.
      const response = await server.fetch(
        new Request(url, {
          headers: {
            ...(await route.request().allHeaders()),
            ...(options.cookie ? { cookie: options.cookie } : {}),
          },
        }),
        env,
      )
      const body = Buffer.from(await response.arrayBuffer())
      options.followingHeld?.()
      await release
      return route.fulfill({
        status: response.status,
        headers: Object.fromEntries(response.headers),
        body,
      })
    }
    // Miniflare's local proxy refuses an Origin outside its own hostnames.
    const { origin: _origin, ...headers } = await route.request().allHeaders()
    if (options.cookie) headers.cookie = options.cookie
    const request =
      route.request().method() === 'GET'
        ? new Request(url, { headers })
        : new Request(url, {
            method: route.request().method(),
            headers: { ...headers, origin: TEST_ORIGIN },
            body: route.request().postData(),
          })
    const response = await server.fetch(request, env)
    await route.fulfill({
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: Buffer.from(await response.arrayBuffer()),
    })
  })
  const discovery = page
    .waitForResponse('**/api/home/discover')
    .then((response) => response.json() as Promise<HomeDiscover>)
  await options.beforeNavigation?.(page)
  const response = await page.goto(`${TEST_ORIGIN}/`, {
    waitUntil: options.faces ? 'commit' : 'load',
  })
  const initial =
    (await response!.text()).match(/class="card-cover compact-slide"/g)
      ?.length ?? 0
  const [slides, discover] = await Promise.all([
    initial === HOME_SSR_CARDS ? firstSlides : [],
    discovery,
  ])
  const root = page.locator('#home-tab-all-panel')
  // These scenarios exercise the expanded timeline. The linked cards of the
  // first HTML are visible before either of these responses reaches the screen.
  await expect
    .poll(() => root.locator('.timeline-card').count(), POLL)
    .toBe(Math.min(initial + slides.length, HOME_TIMELINE_FIRST))
  const carousels = [
    discover.people,
    discover.communities,
    discover.gatherings ?? [],
  ].filter((list) => list.length > 0)
  await expect
    .poll(() => root.locator('.timeline-carousel').count(), POLL)
    .toBe(carousels.length)
  return page
}

const POLL = { timeout: 10_000 }
const panel = (page: Page) => page.locator('[role="tabpanel"]:visible')

async function seedDecks(count: number, ownerId = OWNER_ID, from = 100) {
  for (let index = 0; index < count; index++)
    await seedPublic(
      database,
      `deck-${ownerId}-${index}`,
      from + index,
      `Talk ${index}`,
      ownerId,
    )
}

/** What the "all" list holds in order: `deck` or the carousel's name. */
const order = (page: Page) =>
  panel(page)
    .locator('.timeline-list > li')
    .evaluateAll((items) =>
      items.map((item) =>
        item.classList.contains('timeline-carousel')
          ? (item.querySelector('.carousel-track')?.id ?? 'carousel')
          : 'deck',
      ),
    )

test('F44-AC36: Given a focused initial cover and a newer publication during hydration, When the continuation arrives, Then it requests only the next slides and preserves the focused link', async () => {
  await seedDecks(14)
  const requests: string[] = []
  const page = await openTop({
    cookie: owner,
    requests,
    beforeNavigation: async (page) => {
      await page.addInitScript(() => {
        const observer = new MutationObserver(() => {
          const first = document.querySelector<HTMLAnchorElement>(
            '#home-tab-all-panel a.compact-slide',
          )
          if (!first) return
          first.focus()
          first.dataset.initialFocus = 'yes'
          observer.disconnect()
        })
        observer.observe(document, { childList: true, subtree: true })
      })
    },
    beforeContinuation: () =>
      seedPublic(database, 'new-since-render', 10000, 'New since render').then(
        () => {},
      ),
  })
  const covers = page.locator('#home-tab-all-panel a.compact-slide')
  expect(await covers.count()).toBe(12)
  const hrefs = await covers.evaluateAll((nodes) =>
    nodes.map((node) => node.getAttribute('href')),
  )
  expect(new Set(hrefs).size).toBe(12)
  expect(hrefs).not.toContain('/@owner/new-since-render')
  expect(
    await covers
      .first()
      .evaluate(
        (node) =>
          node === document.activeElement &&
          node.getAttribute('data-initial-focus') === 'yes',
      ),
  ).toBe(true)
  const publicRequests = requests.filter((path) =>
    path.startsWith('/api/public/slides?'),
  )
  expect(publicRequests).toHaveLength(1)
  const cursor = new URL(publicRequests[0]!, TEST_ORIGIN).searchParams
  // Twelve came with the page: the client only asks whether more stand after.
  expect(cursor.get('limit')).toBe('1')
  expect(hrefs[11]).toBe('/@' + cursor.get('handle') + '/' + cursor.get('slug'))
  expect(
    requests.filter((path) => path.startsWith('/api/home/following-slides')),
  ).toHaveLength(0)
  await page.getByRole('tab', { name: 'フォロー' }).click()
  await expect
    .poll(
      () =>
        requests.filter((path) => path.startsWith('/api/home/following-slides'))
          .length,
    )
    .toBe(1)
  await page.close()
})

test('F44-AC36: Given zero, one, eleven or twelve public cards, When the timeline hydrates, Then no places are held and only a full initial row checks for a continuation', async () => {
  let seeded = 0
  for (const count of [0, 1, 11, HOME_SSR_CARDS]) {
    for (; seeded < count; seeded++)
      await seedPublic(
        database,
        `deck-${seeded}`,
        100 + seeded,
        `Talk ${seeded}`,
      )
    const requests: string[] = []
    const page = await openTop({ requests })
    expect(
      await page.locator('#home-tab-all-panel a.compact-slide').count(),
    ).toBe(count)
    expect(
      requests.filter((path) => path.startsWith('/api/public/slides')),
    ).toHaveLength(count === HOME_SSR_CARDS ? 1 : 0)
    expect(
      requests.filter((path) => path.startsWith('/api/home/following-slides')),
    ).toEqual([])
    expect(
      await panel(page).getByRole('button', { name: 'もっと見る' }).count(),
    ).toBe(0)
    await page.getByRole('tab', { name: 'フォロー' }).click()
    await panel(page).locator('.home-prompt').waitFor(POLL)
    expect(
      requests.filter((path) => path.startsWith('/api/home/following-slides')),
    ).toEqual([])
    await page.close()
  }
})

test('F44-AC8, F44-AC36: Given a visitor who opened the signed-out following tab, When they sign in through the header and return home, Then the tab fetches their followed decks', async ({
  onTestFinished,
}) => {
  const login = 'reader-login'
  const id = 'reader-through-header'
  await seedPerson(database, id, login)
  await drizzle(database)
    .insert(accounts)
    .values({ user_id: id, handle: login, created_at: 5 })
  await follow(database, { follower: id, followee: BOB, now: 1 })
  await seedPublic(database, 'bobs-talk', 100, 'Bob’s talk', BOB)
  const requests: string[] = []
  // A real HTTP origin lets the browser store the session cookie and follow
  // both redirects from the code form back to the home document.
  const http = createServer(async (incoming, outgoing) => {
    const url = new URL(incoming.url ?? '/', TEST_ORIGIN)
    requests.push(url.pathname)
    const headers = new Headers()
    for (const [name, value] of Object.entries(incoming.headers))
      if (typeof value === 'string' && name !== 'host') headers.set(name, value)
    headers.delete('origin')
    if (incoming.method === 'POST') headers.set('origin', TEST_ORIGIN)
    const response = await server.fetch(
      new Request(url, {
        method: incoming.method,
        headers,
        body: incoming.method === 'POST' ? await buffer(incoming) : undefined,
      }),
      env,
    )
    outgoing.writeHead(response.status, {
      ...Object.fromEntries(response.headers),
      'set-cookie': response.headers.getSetCookie(),
    })
    outgoing.end(Buffer.from(await response.arrayBuffer()))
  })
  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve))
  const origin = 'http://localhost:' + (http.address() as AddressInfo).port
  const page = await browser.newPage()
  onTestFinished(async () => {
    await page.close()
    http.closeAllConnections()
    await new Promise<void>((resolve) => http.close(() => resolve()))
  })
  await page.route(
    (url) => url.origin !== origin,
    (route) => route.abort(),
  )
  await page.goto(origin)
  await page.getByRole('tab', { name: 'フォロー' }).click()
  await panel(page).locator('.home-prompt').waitFor(POLL)
  await page.locator('.site-header a.sign-in').click()
  await page
    .locator('form[action="/login"] input[name="email"]')
    .fill(emailOf(login))
  await page.locator('form[action="/login"] button[type="submit"]').click()
  const codeField = page.locator(
    'form[action="/login/code"] input[name="code"]',
  )
  await codeField.waitFor(POLL)
  const code = await lastCode(database, emailOf(login))
  expect(code).toBeTruthy()
  await codeField.fill(code!)
  await page.locator('form[action="/login/code"] button[type="submit"]').click()
  await page.waitForURL(origin + '/')
  await page.getByRole('tab', { name: 'フォロー' }).click()
  await expect
    .poll(() => panel(page).locator('.deck-cover-name').allTextContents(), POLL)
    .toEqual(['Bob’s talk'])
  expect(
    requests.filter((path) => path.startsWith('/api/home/following-slides')),
  ).toHaveLength(1)
})

test('F44-AC1, F44-AC2, F44-AC3: Given the top page, When it opens, Then two tabs stand under the drop frame, "すべて" is chosen, and the arrow keys move between them without changing the URL', async () => {
  const page = await openTop()
  const tabs = page.getByRole('tab')
  expect(await tabs.allTextContents()).toEqual(['すべて', 'フォロー'])
  expect(await tabs.first().getAttribute('aria-selected')).toBe('true')
  await tabs.first().press('ArrowRight')
  expect(await tabs.nth(1).getAttribute('aria-selected')).toBe('true')
  expect(
    await tabs.nth(1).evaluate((tab) => document.activeElement === tab),
  ).toBe(true)
  await tabs.nth(1).press('Home')
  expect(await tabs.first().getAttribute('aria-selected')).toBe('true')
  expect(page.url()).toBe(`${TEST_ORIGIN}/`)
  expect((await tabs.first().boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await page.close()
})

test('F44-AC4, F44-AC10, F44-AC11: Given public slides, When the top opens at 1280px, Then they stand two across, newest first, each with a link to its viewer that has a name and no sentence', async () => {
  await seedDecks(3)
  await seedPublic(database, 'bobs', 900, 'Bob’s', BOB)
  const page = await openTop()
  const cards = panel(page).locator('.timeline-card')
  expect(await cards.count()).toBe(4)
  expect(await cards.first().locator('.deck-cover-name').textContent()).toBe(
    'Bob’s',
  )
  const first = (await cards.nth(0).boundingBox())!
  const second = (await cards.nth(1).boundingBox())!
  expect(second.y).toBe(first.y)
  expect(second.x).toBeGreaterThan(first.x)
  const open = cards.first().getByRole('link', { name: 'Bob’s', exact: true })
  expect(await open.getAttribute('href')).toBe('/@bob/bobs')
  expect(await open.locator('.deck-cover').count()).toBe(1)
  expect((await open.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await page.close()
})

test('F44-AC10, F44-AC24: Given public slides, When the top opens at 375px, Then they stand one across and the page does not run sideways', async () => {
  await seedDecks(6)
  const page = await openTop({ width: 375 })
  const cards = panel(page).locator('.timeline-card')
  const first = (await cards.nth(0).boundingBox())!
  const second = (await cards.nth(1).boundingBox())!
  expect(second.x).toBe(first.x)
  expect(second.y).toBeGreaterThan(first.y)
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    ),
  ).toBe(true)
  await page.close()
})

test('F44-AC15, F44-AC16: Given twelve slides, people and a community, When the top opens, Then people stand after the 4th slide and communities after the 10th, and "show more" adds slides without a carousel', async () => {
  await seedDecks(12)
  await seedCommunity(database, {
    id: 61,
    handle: 'kanagawapm',
    links: ['https://kanagawapm.connpass.com/'],
    creator: BOB,
  })
  await seedDecks(3, BOB, 500)
  const page = await openTop()
  const placed = await order(page)
  expect(placed.slice(0, 5)).toEqual([
    'deck',
    'deck',
    'deck',
    'deck',
    'home-carousel-people',
  ])
  expect(placed.indexOf('home-carousel-communities')).toBe(11)
  expect(placed.filter((item) => item === 'deck')).toHaveLength(12)
  await panel(page).getByRole('button', { name: 'もっと見る' }).click()
  await expect
    .poll(() => order(page).then((items) => items.length), POLL)
    .toBe(17)
  expect(
    (await order(page)).filter((item) => item.startsWith('home-carousel')),
  ).toHaveLength(2)
  await panel(page).getByRole('tab').first().isVisible()
  await page.close()
})

test('F44-AC15, F44-AC34: Given a gathering with two talks, When the reader opens its card after the second slide, Then they reach the page listing both talks', async () => {
  await seedDecks(3)
  const url = 'https://yapcjapan.org/2026tokyo'
  for (const index of [0, 1])
    await seedTalkLink(database, {
      deckId: `deck-${OWNER_ID}-${index}`,
      url,
      title: 'YAPC::Tokyo 2026',
    })
  const page = await openTop({ width: 375 })
  const card = panel(page).getByRole('link', { name: /YAPC::Tokyo 2026/ })
  await card.waitFor(POLL)
  expect((await order(page)).slice(0, 4)).toEqual([
    'deck',
    'deck',
    'home-carousel-gatherings',
    'deck',
  ])
  expect(await card.innerText()).toContain('Talk 0')
  expect(await card.innerText()).toContain('Talk 1')
  expect(await card.getAttribute('href')).toBe('/link/yapcjapan.org/2026tokyo')
  await Promise.all([
    page.waitForURL(TEST_ORIGIN + '/link/yapcjapan.org/2026tokyo'),
    card.click(),
  ])
  await page.getByRole('heading', { name: 'YAPC::Tokyo 2026' }).waitFor(POLL)
  for (const name of ['Talk 0', 'Talk 1'])
    await page.getByRole('link', { name, exact: true }).waitFor(POLL)
  await page.close()
})

test('F44-AC15: Given three slides, When the top opens, Then the carousels stand after the last slide, people first', async () => {
  await seedDecks(3)
  const page = await openTop()
  expect(await order(page)).toEqual([
    'deck',
    'deck',
    'deck',
    'home-carousel-people',
  ])
  await page.close()
})

test('F44-AC13, F44-AC25: Given 105 slides, When the top opens and "show more" is pressed, Then the next hundred come once, no slide twice, and scrolling adds nothing', async () => {
  await seedDecks(105)
  const page = await openTop()
  const cards = () => panel(page).locator('.timeline-card')
  expect(await cards().count()).toBe(12)
  await page.mouse.wheel(0, 100_000)
  await page.waitForTimeout(500)
  expect(await cards().count()).toBe(12)
  await panel(page).getByRole('button', { name: 'もっと見る' }).click()
  await expect.poll(() => cards().count(), POLL).toBe(105)
  const hrefs = await cards()
    .locator('a.compact-slide')
    .evaluateAll((links) => links.map((link) => link.getAttribute('href')))
  expect(new Set(hrefs).size).toBe(105)
  expect(
    await panel(page).getByRole('button', { name: 'もっと見る' }).count(),
  ).toBe(0)
  await page.close()
}, 60_000)

test('F44-AC14: Given the next slides fail to load once, When "show more" is pressed, Then the slides stay, the failure is told, and asking again adds them', async () => {
  await seedDecks(14)
  const page = await openTop({ failMore: 1 })
  await panel(page).getByRole('button', { name: 'もっと見る' }).click()
  await panel(page).getByText('続きを読み込めませんでした。').waitFor(POLL)
  expect(await panel(page).locator('.timeline-card').count()).toBe(12)
  await panel(page).getByRole('button', { name: 'もう一度読み込む' }).click()
  await expect
    .poll(() => panel(page).locator('.timeline-card').count(), POLL)
    .toBe(14)
  await page.close()
})

test('F44-AC4, F44-AC17: Given Alice follows Carol, When she opens the top, Then the carousel offers Bob first, then Carol as followed, and not Alice', async () => {
  await seedPublic(database, 'bobs', 900, 'Bob’s', BOB)
  await seedPublic(database, 'mine', 800, 'Mine')
  await follow(database, { follower: OWNER_ID, followee: CAROL, now: 1 })
  const page = await openTop({ cookie: owner })
  expect(await panel(page).locator('.carousel-card').allTextContents()).toEqual(
    [
      expect.stringMatching(/@bob.*フォロー$/),
      expect.stringMatching(/@carol.*フォロー中$/),
    ],
  )
  await page.close()
})

test('F44-AC17, F44-AC21: Given Alice follows everyone, When she opens the top, Then the people carousel stands with "フォロー中" buttons, and pressing one unfollows in place', async () => {
  await seedDecks(2)
  for (const followee of [BOB, CAROL])
    await follow(database, { follower: OWNER_ID, followee, now: 1 })
  const page = await openTop({ cookie: owner })
  const people = panel(page).locator('.timeline-carousel-people')
  await people.locator('.carousel-card').first().waitFor(POLL)
  expect(
    await people.locator('.carousel-card button').allTextContents(),
  ).toEqual(['フォロー中', 'フォロー中'])
  const card = people.locator('.carousel-card', { hasText: '@bob' })
  await card.getByRole('button', { name: '@bob のフォローを解除する' }).click()
  await card.getByRole('button', { name: '@bob をフォローする' }).waitFor(POLL)
  expect(await card.getByRole('button').innerText()).toBe('フォロー')
  const left = await database
    .prepare(
      'SELECT followee_user_id AS id FROM follows WHERE follower_user_id = ?',
    )
    .bind(OWNER_ID)
    .all<{ id: string }>()
  expect(left.results.map((row) => row.id)).toEqual([CAROL])
  // Pressing again follows him back.
  await card.getByRole('button', { name: '@bob をフォローする' }).click()
  await card
    .getByRole('button', { name: '@bob のフォローを解除する' })
    .waitFor(POLL)
  await page.close()
})

test('F44-AC19, F44-AC21: Given Alice with Bob in the people carousel, When she presses "フォロー", Then it becomes "フォロー中" in place, the follow is stored, and pressing again unfollows', async () => {
  await seedDecks(2)
  const page = await openTop({ cookie: owner })
  const card = panel(page).locator('.carousel-card', { hasText: '@bob' })
  expect(await card.innerText()).not.toMatch(/新しく|フォロワー|件/)
  const navigations: string[] = []
  page.on('framenavigated', (frame) => navigations.push(frame.url()))
  await card.getByRole('button', { name: '@bob をフォローする' }).click()
  await expect
    .poll(
      () =>
        card
          .getByRole('button', { name: '@bob のフォローを解除する' })
          .innerText(),
      POLL,
    )
    .toBe('フォロー中')
  // Whom one follows is yellow here too (DESIGN.md, "色").
  const button = card.locator('.follow-form button')
  const colour = () =>
    button.evaluate((el) => getComputedStyle(el).backgroundColor)
  expect(await colour()).toBe('rgb(255, 210, 60)')
  expect(navigations).toEqual([])
  const stored = await database
    .prepare(
      'SELECT count(*) AS n FROM follows WHERE follower_user_id = ? AND followee_user_id = ?',
    )
    .bind(OWNER_ID, BOB)
    .first<{ n: number }>()
  expect(stored?.n).toBe(1)
  await card.getByRole('button', { name: '@bob のフォローを解除する' }).click()
  await card.getByRole('button', { name: '@bob をフォローする' }).waitFor(POLL)
  expect(await colour()).not.toBe('rgb(255, 210, 60)')
  const gone = await database
    .prepare('SELECT count(*) AS n FROM follows WHERE follower_user_id = ?')
    .bind(OWNER_ID)
    .first<{ n: number }>()
  expect(gone?.n).toBe(0)
  await page.close()
})

test('F44-AC18, F44-AC20, F44-AC21: Given a community Alice does not follow, When she presses its "フォロー", Then the community follow is stored in place', async () => {
  await seedCommunity(database, {
    id: 61,
    handle: 'kanagawapm',
    name: 'Kanagawa.pm',
    links: ['https://kanagawapm.connpass.com/'],
    creator: BOB,
  })
  const page = await openTop({ cookie: owner })
  const card = panel(page).locator(
    '#home-carousel-communities .carousel-card',
    { hasText: 'Kanagawa.pm' },
  )
  await card.getByRole('button', { name: 'Kanagawa.pm をフォローする' }).click()
  await card
    .getByRole('button', { name: 'Kanagawa.pm のフォローを解除する' })
    .waitFor(POLL)
  const stored = await database
    .prepare(
      'SELECT count(*) AS n FROM community_follows WHERE user_id = ? AND community_id = 61',
    )
    .bind(OWNER_ID)
    .first<{ n: number }>()
  expect(stored?.n).toBe(1)
  await page.close()
})

test('F44-AC22: Given a visitor who is not signed in, When they press a card’s "フォロー", Then the sign-in prompt opens and no follow is sent', async () => {
  await seedDecks(2)
  const page = await openTop()
  const posts: string[] = []
  page.on('request', (request) => {
    if (request.method() === 'POST') posts.push(request.url())
  })
  await panel(page).getByRole('link', { name: '@bob をフォローする' }).click()
  await page.getByRole('dialog').waitFor(POLL)
  expect(
    await page
      .getByRole('dialog')
      .getByRole('link', { name: 'ログインして続ける' })
      .getAttribute('href'),
  ).toBe('/login?to=top')
  expect(posts).toEqual([])
  await page.close()
})

test('F44-AC8: Given a visitor who is not signed in, When they choose "フォロー", Then no slide stands, the explanation and the way to sign in do, and "すべて" is one press away', async () => {
  await seedDecks(2)
  const page = await openTop()
  await page.getByRole('tab', { name: 'フォロー' }).click()
  const tab = panel(page)
  await tab
    .getByText('フォローした人やコミュニティの新しいスライドが、ここに並びます')
    .waitFor(POLL)
  expect(await tab.locator('.timeline-card').count()).toBe(0)
  expect(
    await tab
      .getByRole('link', { name: 'ログインしてフォローする' })
      .getAttribute('href'),
  ).toBe('/login?to=top')
  await tab.getByRole('button', { name: 'すべてを見る' }).click()
  expect(
    await page
      .getByRole('tab', { name: 'すべて' })
      .getAttribute('aria-selected'),
  ).toBe('true')
  await page.close()
})

test('F44-AC5, F44-AC7, F44-AC9: Given Alice follows Carol and a community, When she opens "フォロー", Then their slides stand as one list with their sources, and with nobody followed she is told so', async () => {
  const empty = await openTop({ cookie: owner })
  await empty.getByRole('tab', { name: 'フォロー' }).click()
  await panel(empty)
    .getByText('フォローしている人やコミュニティの新着は、まだありません。')
    .waitFor(POLL)
  await empty.close()

  await follow(database, { follower: OWNER_ID, followee: CAROL, now: 1 })
  await seedCommunity(database, {
    id: 61,
    handle: 'kanagawapm',
    name: 'Kanagawa.pm',
    links: ['https://kanagawapm.connpass.com/'],
    creator: OWNER_ID,
  })
  await unfollowCommunity(database, { userId: OWNER_ID, communityId: 61 })
  await followCommunity(database, { userId: OWNER_ID, communityId: 61, now: 1 })
  await seedPublic(database, 'carols', 300, 'Carol’s', CAROL)
  await seedPublic(database, 'bobs-talk', 200, 'Bob’s talk', BOB)
  await seedTalkLink(database, {
    deckId: 'bobs-talk',
    owner: BOB,
    url: 'https://kanagawapm.connpass.com/event/1/',
  })
  await drizzle(database)
    .insert(accounts)
    .values({ user_id: '4', handle: 'dave', created_at: 6 })
  await seedPublic(database, 'strangers', 900, 'Stranger’s', '4')
  const page = await openTop({ cookie: owner })
  await page.getByRole('tab', { name: 'フォロー' }).click()
  const cards = panel(page).locator('.timeline-card')
  await expect.poll(() => cards.count(), POLL).toBe(2)
  expect(await cards.locator('.deck-cover-name').allTextContents()).toEqual([
    'Carol’s',
    'Bob’s talk',
  ])
  expect(await cards.nth(0).locator('.source-label').innerText()).toBe(
    'フォロー中',
  )
  expect(await cards.nth(1).locator('.card-source').innerText()).toBe(
    'Kanagawa.pm',
  )
  expect(await panel(page).locator('.timeline-carousel').count()).toBe(0)
  await page.close()
})

test('F44-AC7, F44-AC26: Given Alice follows Bob, whose talk is in a community she does not follow, When she follows that community in the carousel and goes back to "フォロー", Then the card names the community and no longer says "フォロー中"', async () => {
  await follow(database, { follower: OWNER_ID, followee: BOB, now: 1 })
  await seedCommunity(database, {
    id: 61,
    handle: 'kanagawapm',
    name: 'Kanagawa.pm',
    links: ['https://kanagawapm.connpass.com/'],
    creator: BOB,
  })
  await seedPublic(database, 'bobs-talk', 200, 'Bob’s talk', BOB)
  await seedTalkLink(database, {
    deckId: 'bobs-talk',
    owner: BOB,
    url: 'https://kanagawapm.connpass.com/event/1/',
  })
  const page = await openTop({ cookie: owner })
  await page.getByRole('tab', { name: 'フォロー' }).click()
  const card = panel(page).locator('.timeline-card')
  await expect
    .poll(() => card.locator('.source-label').isVisible(), POLL)
    .toBe(true)
  expect(await card.locator('.source-label').innerText()).toBe('フォロー中')
  expect(await card.locator('.card-source').count()).toBe(0)

  // Meanwhile Bob publishes a new version, under the same address.
  const orm = drizzle(database)
  const id = await seedDeployment(database, 'bobs-talk')
  await orm
    .update(deployments)
    .set({ ready_at: 300, title: 'Bob’s new talk' })
    .where(eq(deployments.id, id))
  await orm
    .update(decks)
    .set({ public_deployment_id: id })
    .where(eq(decks.id, 'bobs-talk'))
  await page.getByRole('tab', { name: 'すべて' }).click()
  const community = panel(page).locator(
    '#home-carousel-communities .carousel-card',
    {
      hasText: 'Kanagawa.pm',
    },
  )
  await community
    .getByRole('button', { name: 'Kanagawa.pm をフォローする' })
    .click()
  await community
    .getByRole('button', { name: 'Kanagawa.pm のフォローを解除する' })
    .waitFor(POLL)
  await page.getByRole('tab', { name: 'フォロー' }).click()
  await expect
    .poll(() => card.locator('.card-source').allInnerTexts(), POLL)
    .toEqual(['Kanagawa.pm'])
  expect(await card.locator('.source-label').isHidden()).toBe(true)
  const cover = card.getByRole('link', { name: 'Bob’s new talk' })
  expect(await cover.locator('img[data-cover]').getAttribute('src')).toBe(
    coverShotPath(id),
  )
  await page.close()
})

/** Counts the requests for the "following" list a page sends. */
const countFollowingRequests = (page: Page) => {
  const seen: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('/api/home/following-slides'))
      seen.push(request.url())
  })
  return seen
}

test('F44-AC21: Given a followed card, when its release response has no boolean or the connection fails, then its button keeps its state and can retry', async () => {
  await seedDecks(2)
  await seedPublic(database, 'bobs', 900, 'Bob’s', BOB)
  const page = await openTop({ cookie: owner })
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  const follow = panel(page).getByRole('button', {
    name: '@bob をフォローする',
  })
  const release = panel(page).getByRole('button', {
    name: '@bob のフォローを解除する',
  })
  await follow.click()
  await release.waitFor(POLL)
  const endpoint = '**/follows/bob/release'
  await page.route(endpoint, (route) => route.fulfill({ json: {} }), {
    times: 1,
  })
  await Promise.all([page.waitForResponse(endpoint), release.click()])
  await expect.poll(() => release.isEnabled({ timeout: 1500 }), POLL).toBe(true)
  await page.route(endpoint, (route) => route.abort(), { times: 1 })
  await Promise.all([page.waitForEvent('requestfailed'), release.click()])
  await expect.poll(() => release.isEnabled(), POLL).toBe(true)
  await release.click()
  await follow.waitFor(POLL)
  expect(errors).toEqual([])
  await page.close()
})

test('F44-AC21: Given a pending follow as the document is frozen, a late success cannot change it and restoring it reads the current state', async () => {
  await seedDecks(2)
  await seedPublic(database, 'bobs', 900, 'Bob’s', BOB)
  const page = await openTop({ cookie: owner })
  const asked = Promise.withResolvers<void>()
  const held = Promise.withResolvers<void>()
  let posts = 0
  await page.route('**/follows', async (route) => {
    posts++
    asked.resolve()
    await held.promise
    await route.fulfill({ json: { following: true } })
  })
  const follow = panel(page).getByRole('button', {
    name: '@bob をフォローする',
  })
  await follow.click()
  await asked.promise
  expect(await follow.isDisabled()).toBe(true)
  const box = await follow.boundingBox()
  await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2)
  await page.evaluate(() =>
    window.dispatchEvent(
      new PageTransitionEvent('pagehide', { persisted: true }),
    ),
  )
  const received = page.waitForResponse('**/follows')
  held.resolve()
  await (await received).finished()
  expect(await follow.isVisible()).toBe(true)
  expect(posts).toBe(1)
  const fresh = page.waitForRequest(
    (request) =>
      request.isNavigationRequest() && request.url() === TEST_ORIGIN + '/',
  )
  await page.evaluate(() =>
    window.dispatchEvent(
      new PageTransitionEvent('pageshow', { persisted: true }),
    ),
  )
  await fresh
  await follow.waitFor(POLL)
  await expect.poll(() => follow.isEnabled(), POLL).toBe(true)
  await page.close()
})

test('F44-AC26: Given Alice follows nobody, When she follows Bob in the carousel and then chooses "フォロー", Then Bob’s slide stands there, and unfollowing him takes it away again', async () => {
  await seedDecks(2)
  await seedPublic(database, 'bobs', 900, 'Bob’s', BOB)
  const page = await openTop({ cookie: owner })
  const requests = countFollowingRequests(page)
  const card = panel(page).locator('.carousel-card', { hasText: '@bob' })
  await card.getByRole('button', { name: '@bob をフォローする' }).click()
  await card
    .getByRole('button', { name: '@bob のフォローを解除する' })
    .waitFor(POLL)
  await page.getByRole('tab', { name: 'フォロー' }).click()
  await expect
    .poll(
      () =>
        panel(page)
          .locator('.timeline-card .deck-cover-name')
          .allTextContents(),
      POLL,
    )
    .toEqual(['Bob’s'])
  // One list asked for after the change, not one per press or per second.
  expect(requests).toHaveLength(1)

  await page.getByRole('tab', { name: 'すべて' }).click()
  await card.getByRole('button', { name: '@bob のフォローを解除する' }).click()
  await card.getByRole('button', { name: '@bob をフォローする' }).waitFor(POLL)
  await page.getByRole('tab', { name: 'フォロー' }).click()
  await panel(page)
    .getByText('フォローしている人やコミュニティの新着は、まだありません。')
    .waitFor(POLL)
  expect(await panel(page).locator('.timeline-card').count()).toBe(0)
  await page.close()
})

test('F44-AC26: Given the "following" list is still on its way, When Alice follows Bob and chooses "フォロー", Then the list after the follow stands there, and after unfollowing, the list without him', async () => {
  await seedDecks(2)
  await seedPublic(database, 'bobs', 900, 'Bob’s', BOB)
  let release = () => {}
  let held = () => {}
  const oldRead = new Promise<void>((resolve) => {
    held = resolve
  })
  const page = await openTop({
    cookie: owner,
    holdFollowing: new Promise<void>((resolve) => (release = resolve)),
    followingHeld: () => held(),
  })
  await page.getByRole('tab', { name: 'フォロー' }).click()
  await oldRead
  await page.getByRole('tab', { name: 'すべて' }).click()
  const card = panel(page).locator('.carousel-card', { hasText: '@bob' })
  await card.getByRole('button', { name: '@bob をフォローする' }).click()
  await card
    .getByRole('button', { name: '@bob のフォローを解除する' })
    .waitFor(POLL)
  await page.getByRole('tab', { name: 'フォロー' }).click()
  release()
  await expect
    .poll(
      () =>
        panel(page)
          .locator('.timeline-card .deck-cover-name')
          .allTextContents(),
      POLL,
    )
    .toEqual(['Bob’s'])
  await page.getByRole('tab', { name: 'すべて' }).click()
  await card.getByRole('button', { name: '@bob のフォローを解除する' }).click()
  await card.getByRole('button', { name: '@bob をフォローする' }).waitFor(POLL)
  await page.getByRole('tab', { name: 'フォロー' }).click()
  await panel(page)
    .getByText('フォローしている人やコミュニティの新着は、まだありません。')
    .waitFor(POLL)
  await page.close()
})

test('F44-AC26: Given Alice follows nobody, When she follows a community in the carousel and chooses "フォロー", Then the slides of its talks stand there', async () => {
  await seedCommunity(database, {
    id: 61,
    handle: 'kanagawapm',
    name: 'Kanagawa.pm',
    links: ['https://kanagawapm.connpass.com/'],
    creator: BOB,
  })
  await seedPublic(database, 'bobs-talk', 200, 'Bob’s talk', BOB)
  await seedTalkLink(database, {
    deckId: 'bobs-talk',
    owner: BOB,
    url: 'https://kanagawapm.connpass.com/event/1/',
  })
  const page = await openTop({ cookie: owner })
  const card = panel(page).locator(
    '#home-carousel-communities .carousel-card',
    { hasText: 'Kanagawa.pm' },
  )
  await card.getByRole('button', { name: 'Kanagawa.pm をフォローする' }).click()
  await card
    .getByRole('button', { name: 'Kanagawa.pm のフォローを解除する' })
    .waitFor(POLL)
  await page.getByRole('tab', { name: 'フォロー' }).click()
  await expect
    .poll(
      () =>
        panel(page)
          .locator('.timeline-card .deck-cover-name')
          .allTextContents(),
      POLL,
    )
    .toEqual(['Bob’s talk'])
  await page.close()
})

test('F44-AC26: Given Alice already follows Carol, When she follows Bob twice over in a row (follow, unfollow, follow) and chooses "フォロー", Then Carol’s and Bob’s slides stand there from one request', async () => {
  await follow(database, { follower: OWNER_ID, followee: CAROL, now: 1 })
  await seedPublic(database, 'carols', 300, 'Carol’s', CAROL)
  await seedPublic(database, 'bobs', 900, 'Bob’s', BOB)
  const page = await openTop({ cookie: owner })
  const requests = countFollowingRequests(page)
  const card = panel(page).locator('.carousel-card', { hasText: '@bob' })
  await card.getByRole('button', { name: '@bob をフォローする' }).click()
  await card.getByRole('button', { name: '@bob のフォローを解除する' }).click()
  await card.getByRole('button', { name: '@bob をフォローする' }).click()
  await card
    .getByRole('button', { name: '@bob のフォローを解除する' })
    .waitFor(POLL)
  await page.getByRole('tab', { name: 'フォロー' }).click()
  await expect
    .poll(
      () =>
        panel(page)
          .locator('.timeline-card .deck-cover-name')
          .allTextContents(),
      POLL,
    )
    .toEqual(['Bob’s', 'Carol’s'])
  expect(requests).toHaveLength(1)
  await page.close()
})

test('F44-AC26: Given a visitor who is not signed in, When they press a card’s "フォロー" and then choose "フォロー", Then no list is asked for again', async () => {
  await seedDecks(2)
  const page = await openTop()
  const requests = countFollowingRequests(page)
  await panel(page).getByRole('link', { name: '@bob をフォローする' }).click()
  await page.getByRole('dialog').waitFor(POLL)
  await page.keyboard.press('Escape')
  await page.getByRole('tab', { name: 'フォロー' }).click()
  await panel(page).locator('.home-prompt').waitFor(POLL)
  expect(requests).toEqual([])
  await page.close()
})

test('F44-AC16: Given "show more" was pressed in "すべて", When the visitor goes to "フォロー" and back, Then "すべて" starts again from its first slides', async () => {
  await seedDecks(14)
  const page = await openTop()
  await panel(page).getByRole('button', { name: 'もっと見る' }).click()
  await expect
    .poll(() => panel(page).locator('.timeline-card').count(), POLL)
    .toBe(14)
  await page.getByRole('tab', { name: 'フォロー' }).click()
  await page.getByRole('tab', { name: 'すべて' }).click()
  await expect
    .poll(() => panel(page).locator('.timeline-card').count(), POLL)
    .toBe(12)
  await page.close()
})

test('F44-AC23: Given a carousel with many people, When it is wider than its place, Then the track slides and the page does not, and the arrows slide it', async () => {
  const orm = drizzle(database)
  await orm.insert(accounts).values(
    Array.from({ length: 10 }, (_, i) => ({
      user_id: `9${i}`,
      handle: `p${i}`,
      created_at: 100 + i,
    })),
  )
  await seedDecks(5)
  const page = await openTop()
  const track = panel(page).locator('#home-carousel-people')
  const scrollable = await track.evaluate(
    (el) => el.scrollWidth > el.clientWidth,
  )
  expect(scrollable).toBe(true)
  await panel(page).getByRole('button', { name: '次へ' }).first().click()
  await expect
    .poll(() => track.evaluate((el) => el.scrollLeft), POLL)
    .toBeGreaterThan(0)
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    ),
  ).toBe(true)
  await page.close()
})

/** The slides of every carousel: thirteen slides, a gathering, people and a community. */
async function seedFullTop() {
  await seedDecks(10)
  await seedCommunity(database, {
    id: 62,
    handle: 'yokohamapm',
    links: ['https://yokohamapm.connpass.com/'],
    creator: BOB,
  })
  await seedDecks(3, BOB, 500)
  for (const owner of [OWNER_ID, BOB])
    await seedTalkLink(database, {
      deckId: `deck-${owner}-0`,
      owner,
      url: 'https://yapcjapan.org/2026tokyo',
      title: 'YAPC::Tokyo 2026',
    })
}

test.each([
  [1350, 940],
  [375, 2400],
])(
  'F44-AC36, F03-AC223: Given twelve slides, all three carousels arriving after the first paint and the font files last, When the top opens at %ipx, Then no layout shift is recorded while it loads, and the faces then move it by at most 0.1',
  async (width, height) => {
    await seedFullTop()
    const faces = Promise.withResolvers<void>()
    const page = await openTop({
      width,
      faces: faces.promise,
      beforeNavigation: async (page) => {
        await page.setViewportSize({ width, height })
        await page.addInitScript(() => {
          const shifts: { value: number; sources: string[] }[] = []
          Object.assign(window, { shifts })
          new PerformanceObserver((list) => {
            for (const entry of list.getEntries() as (PerformanceEntry & {
              value: number
              sources: { node?: Node | null }[]
            })[])
              shifts.push({
                value: entry.value,
                sources: entry.sources.map(
                  (source) =>
                    `${source.node?.nodeName}.${(source.node as Element | null)?.className ?? ''}`,
                ),
              })
          }).observe({ type: 'layout-shift', buffered: true })
        })
        // The carousels come after the slides have been drawn.
        await page.route('**/api/home/discover', async (route) => {
          await new Promise((resolve) => setTimeout(resolve, 300))
          await route.fallback()
        })
      },
    })
    expect(await order(page)).toEqual([
      'deck',
      'deck',
      'home-carousel-gatherings',
      'deck',
      'deck',
      'home-carousel-people',
      ...Array<string>(6).fill('deck'),
      'home-carousel-communities',
      'deck',
      'deck',
    ])
    await panel(page).getByRole('button', { name: 'もっと見る' }).waitFor(POLL)
    const shifts = () =>
      page.evaluate(
        () => (window as unknown as { shifts: { value: number }[] }).shifts,
      )
    expect(await shifts()).toEqual([])

    faces.resolve()
    await page.waitForLoadState('load')
    await page.evaluate(async () => {
      await document.fonts.ready
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      )
    })
    const moved = (await shifts()).reduce((sum, { value }) => sum + value, 0)
    expect(moved).toBeLessThanOrEqual(0.1)
    await page.close()
  },
)

/** Opens the top page with JavaScript disabled, answered by the Worker. */
async function openWithoutScript() {
  const page = await browser.newPage({ javaScriptEnabled: false })
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== TEST_ORIGIN) return route.abort()
    const { origin: _origin, ...headers } = await route.request().allHeaders()
    const response = await server.fetch(new Request(url, { headers }), env)
    await route.fulfill({
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: Buffer.from(await response.arrayBuffer()),
    })
  })
  await page.goto(`${TEST_ORIGIN}/`)
  return page
}

test('F44-AC35, F44-AC12: Given thirteen public slides and JavaScript disabled, When a reader opens the top, Then twelve covers stand, each opens its slide, and no empty carousel place shows', async () => {
  await seedFullTop()
  const page = await openWithoutScript()
  const covers = page.locator('#home-tab-all-panel a.compact-slide')
  expect(await covers.count()).toBe(HOME_SSR_CARDS)
  for (const index of [0, HOME_SSR_CARDS - 1])
    expect(await covers.nth(index).isVisible()).toBe(true)
  expect(
    await page.locator('#home-tab-all-panel .timeline-carousel').count(),
  ).toBe(3)
  expect(
    await page
      .locator('#home-tab-all-panel .timeline-carousel:visible')
      .count(),
  ).toBe(0)
  const last = covers.last()
  const href = await last.getAttribute('href')
  await last.focus()
  await last.press('Enter')
  await page.waitForURL(TEST_ORIGIN + href)
  await page.close()
})

test('F44-AC35: Given twelve covers in the first HTML, When it is read, Then only the first cover is fetched with high priority, the first two at once and the rest lazily', async () => {
  await seedFullTop()
  const page = await openWithoutScript()
  const covers = await page
    .locator('#home-tab-all-panel a.compact-slide img[data-cover]')
    .evaluateAll((images) =>
      images.map((image) => [
        image.getAttribute('loading'),
        image.getAttribute('fetchpriority'),
      ]),
    )
  expect(covers).toEqual([
    ['eager', 'high'],
    ['eager', null],
    ...Array.from({ length: HOME_SSR_CARDS - 2 }, () => ['lazy', null]),
  ])
  expect(await page.locator('img[fetchpriority]').count()).toBe(1)
  await page.close()
})
