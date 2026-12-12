import { readFile } from 'node:fs/promises'
import { chromium, type Browser } from 'playwright'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { addExternalTalk } from '../communities/external-talk-store'
import { seedCommunity, seedTalkLink } from '../communities/test-communities'
import { applyMigrations } from '../db/test-migrations'
import { eventRefOf } from '../events/event-url'
import {
  OWNER_ID,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { linkPagePath } from './link-address'
import { addLink } from './store'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)

// Words with no place to break, as titles sometimes are.
const LONG =
  'Supercalifragilisticexpialidocious_and_a_very_long_unbroken_event_name_x'
// An event with a long title and a group with no community, and two whose
// headings are their long addresses. Event 410635 is left with no slides.
const SOURCE = 'https://kanagawapm.connpass.com/event/410636/'
const URLS = [
  SOURCE,
  'https://luma.com/a-very-long-luma-event-name-without-any-break-at-all-0123456789',
  'https://peatix.com/event/1234567890/view/with/a/long/path/that/does/not/break',
] as const
const PAGES = URLS.map((url) => linkPagePath(eventRefOf(url)!.url))

const SETTLE = { timeout: 10_000 }
let browser: Browser
let cookie = ''
beforeAll(async () => {
  await applyMigrations(platform.env.DB)
  cookie = await signIn(env)
  for (let index = 0; index < 4; index++)
    await seedPublic(platform.env.DB, `talk-${index}`, 100 + index, LONG)
  const links = [...URLS.entries()].map(([index, url]) => [0, url, index])
  for (const [deck, url, index] of [...links, [1, SOURCE, 1], [2, SOURCE, 1]])
    await addLink(platform.env.DB, {
      deckId: `talk-${deck}`,
      ownerUserId: OWNER_ID,
      link: {
        kind: 'event',
        url: String(url),
        title: index === 0 ? LONG : null,
        event: eventRefOf(String(url))!,
      },
      now: 1,
    })
  browser = await chromium.launch()
})
afterAll(async () => {
  await browser?.close()
  await platform.dispose()
})

type Opening = Readonly<{
  width?: number
  signedIn?: boolean
  javaScriptEnabled?: boolean
}>

/** A page whose requests the app answers, with the script of every page. */
async function open(path: string, opening: Opening = {}) {
  const page = await browser.newPage({
    locale: 'ja-JP',
    viewport: { width: opening.width ?? 1280, height: 800 },
    javaScriptEnabled: opening.javaScriptEnabled ?? true,
  })
  const asked: string[] = []
  const external: string[] = []
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== TEST_ORIGIN) {
      external.push(url.href)
      return route.fulfill({ contentType: 'text/html', body: 'intercepted' })
    }
    if (url.pathname === '/share.js')
      return route.fulfill({
        contentType: 'text/javascript',
        body: await readFile('public/share.js'),
      })
    asked.push(route.request().url().slice(TEST_ORIGIN.length))
    const { origin: _origin, ...headers } = await route.request().allHeaders()
    if (opening.signedIn) headers.cookie = cookie
    const response = await server.fetch(new Request(url, { headers }), env)
    const moved = response.headers.get('Location')
    await route.fulfill({
      // A redirect given to the browser here would leave the test's hands,
      // so the browser is told to go on by itself, cookies kept.
      status: moved ? 200 : response.status,
      headers: {
        ...Object.fromEntries(response.headers),
        ...(moved ? { Refresh: `0; url=${moved}` } : {}),
      },
      body: Buffer.from(await response.arrayBuffer()),
    })
  })
  const response = await page.goto(`${TEST_ORIGIN}${path}`)
  return { page, asked, external, response }
}

test('F45-AC31: Given an address pasted whole after /link/, When a browser opens it, Then the `//` arrives as written and the browser ends at the one path', async () => {
  const { page, asked } = await open(
    '/link/https://connpass.com/event/410635/?utm_source=x',
  )
  expect(asked[0]).toBe('/link/https://connpass.com/event/410635/?utm_source=x')
  await expect
    .poll(
      () =>
        page
          .locator('h1')
          .textContent()
          .catch(() => ''),
      SETTLE,
    )
    .toBe('この URL の集まりは、まだありません')
  expect(page.url()).toBe(`${TEST_ORIGIN}/link/connpass.com/event/410635`)
})

test("F45-AC34: Given a /link/ page whose address has its own lang, When the footer's English is pressed, Then the same page is shown in English and the address keeps its query", async () => {
  const path = '/link/example.com/a?b=%E3%81%82&lang=ja'
  const { page } = await open(path)
  await page.locator('.site-footer a[hreflang="en"]').click()
  await expect
    .poll(() => page.locator('html').getAttribute('lang'), SETTLE)
    .toBe('en')
  expect(page.url()).toBe(`${TEST_ORIGIN}${path}`)
  expect(await page.locator('.link-missing-address').textContent()).toBe(
    'https://example.com/a?b=%E3%81%82&lang=ja',
  )
})

test('F45-AC34: Without JavaScript, the language link keeps the complete gathering address and omits a refused address', async () => {
  const path = '/link/example.com/a?b=%E3%81%82&lang=ja'
  const { page } = await open(path, { javaScriptEnabled: false })
  const english = page.locator('.site-footer a[hreflang="en"]')
  expect(await english.getAttribute('href')).toBe(
    `/link?${new URLSearchParams({ to: path, lang: 'en' })}`,
  )
  await english.click()
  await expect
    .poll(() => page.locator('html').getAttribute('lang'), SETTLE)
    .toBe('en')
  expect(page.url()).toBe(`${TEST_ORIGIN}${path}`)
  await page.context().close()

  const refused = await open('/link/ftp://example.com/refused', {
    javaScriptEnabled: false,
  })
  expect(
    await refused.page
      .locator('.site-footer a[hreflang="en"]')
      .getAttribute('href'),
  ).toBe('/link?lang=en')
  await refused.page.context().close()
})

test.each(
  [1280, 375].flatMap((width) =>
    [
      ...PAGES.map((path) => [path, false] as const),
      [`/link/example.com/${LONG}/${LONG}?${LONG}=${LONG}`, false] as const,
      // F29-AC31: the related links of one slide, with the same long names.
      ['/my/slides/talk-0', true] as const,
    ].map(([path, signedIn]) => [width, path, signedIn] as const),
  ),
)(
  'F45-AC21: F29-AC31: Given a %ipx screen and long names and addresses, When %s settles, Then nothing runs past the screen',
  async (width, path, signedIn) => {
    const { page } = await open(path, { width, signedIn })
    await page.waitForLoadState('networkidle')
    const past = await page.evaluate((screen) => {
      const root = document.documentElement
      return {
        overflow: root.scrollWidth - root.clientWidth,
        wide: [...document.querySelectorAll('body *')]
          .filter(
            (element) =>
              element.checkVisibility() &&
              element.getBoundingClientRect().right > screen + 0.5,
          )
          .map((element) => `${element.tagName}.${element.className}`)
          .slice(0, 5),
      }
    }, width)
    expect(past).toEqual({ overflow: 0, wide: [] })
    if (signedIn) {
      // What is measured holds the sentence under each row and the frame of
      // the pages the slide appears on (F29-AC29, F29-AC30).
      const frames = '[data-deck-frame="links"] .link-row-place'
      expect(await page.locator(frames).count()).toBe(URLS.length)
      expect(
        await page.locator('#placed-pages .link-row-title').allTextContents(),
      ).toContain(LONG)
    }
    await page.close()
  },
  20000,
)

test('F45-AC21: Given the pages of the long names, When they open, Then they are the page with the long heading and the offer of a community, the pages headed by an address, and the page of no gathering', async () => {
  const texts = async (path: string) => {
    const { page } = await open(path)
    const read = [
      await page.locator('h1').textContent(),
      await page.locator('.event-community-prompt').count(),
    ]
    await page.close()
    return read
  }
  expect(await texts(PAGES[0]!)).toEqual([LONG, 1])
  expect(await texts(PAGES[1]!)).toEqual([`Luma ${URLS[1]}`, 0])
  expect(await texts(PAGES[2]!)).toEqual([`peatix.com ${URLS[2]}`, 0])
  expect((await texts(`/link/example.com/${LONG}`))[0]).toBe(
    'この URL の集まりは、まだありません',
  )
})

test('F45-AC43: the source button stays at the right edge when the heading wraps', async () => {
  const { page } = await open(PAGES[0]!, { width: 375 })
  const row = await page.locator('.event-heading-row').boundingBox()
  const button = await page
    .getByRole('link', { name: 'リンク先を見る ↗' })
    .boundingBox()
  expect(button!.x + button!.width).toBeCloseTo(row!.x + row!.width, 0)
  await page.close()
})

test('F45-AC30: Given scripts running, When the way to the address’s own page is pressed, Then the check opens with the address, to open or not, and the page stays', async () => {
  const { page } = await open(PAGES[0]!)
  await page.getByRole('link', { name: 'リンク先を見る ↗' }).click()
  const dialog = page.getByRole('dialog')
  await expect.poll(() => dialog.isVisible(), SETTLE).toBe(true)
  expect(await dialog.locator('[data-link-check-url]').textContent()).toBe(
    SOURCE,
  )
  expect(page.url()).toBe(`${TEST_ORIGIN}${PAGES[0]}`)
  expect(
    await dialog.getByRole('link', { name: '開く' }).getAttribute('href'),
  ).toBe(SOURCE)
  await page.close()
})

test('F45-AC30: Given scripts turned off, When the way to the address’s own page is pressed, Then the reader goes there at once', async () => {
  const { page } = await open(PAGES[0]!, { javaScriptEnabled: false })
  await page.route(SOURCE, (route) => route.fulfill({ body: 'the event' }))
  await page.getByRole('link', { name: 'リンク先を見る ↗' }).click()
  await expect.poll(() => page.url(), SETTLE).toBe(SOURCE)
  await page.close()
})

test.each([1280, 375])(
  'F45-AC17: Given a link in no community on a %ipx screen, When its page settles, Then with no cover its heading starts 40px or more below the line under the site header',
  async (width) => {
    const { page } = await open(PAGES[1]!, { width })
    const gap = await page.evaluate(() => {
      const header = document.querySelector('.site-header')!
      const heading = document.querySelector('.event-page h1')!
      return (
        heading.getBoundingClientRect().top -
        header.getBoundingClientRect().bottom
      )
    })
    expect(Math.round(gap)).toBeGreaterThanOrEqual(40)
    expect(await page.locator('.cover-pattern, .cover-image').count()).toBe(0)
    await page.close()
  },
  20000,
)

test('F45-AC17: Given a community event, When its link page opens without JavaScript, Then the logo and cover use the community color under the external-only style policy', async () => {
  const meeting = 'https://tones.connpass.com/event/541/'
  await seedCommunity(env.DB, {
    id: 45,
    handle: 'tones',
    links: ['https://tones.connpass.com/'],
  })
  await seedTalkLink(env.DB, { deckId: 'talk-1', url: meeting })
  const { page, response } = await open('/link/connpass.com/event/541', {
    width: 375,
    javaScriptEnabled: false,
  })
  const policy = await response!.headerValue('Content-Security-Policy')
  expect(policy).toContain("style-src 'self'")
  expect(policy).not.toContain('unsafe-inline')
  expect(await page.locator('main [style]').count()).toBe(0)
  const background = (selector: string) =>
    page
      .locator(selector)
      .first()
      .evaluate((el) => getComputedStyle(el).backgroundColor)
  const logo = await background('.community-logo.tone-red')
  expect(logo).not.toBe('rgba(0, 0, 0, 0)')
  expect(await background('.cover-pattern .tone-red')).toBe(logo)
  await page.close()
})

test('F46-AC17 F46-AC21: Given a long external title on a 375px screen, When its cover is clicked, Then the document opens', async () => {
  const meetingUrl = 'https://group.example/meet'
  const url = 'https://slides.example/external'
  await seedCommunity(env.DB, {
    id: 41,
    handle: 'reader',
    links: ['https://group.example/'],
  })
  await seedTalkLink(env.DB, { deckId: 'talk-3', url: meetingUrl })
  expect(
    (
      await addExternalTalk(env.DB, {
        meetingUrl,
        url,
        title: LONG,
        presenter: 'p'.repeat(50),
        communityId: 41,
        addedBy: OWNER_ID,
        playerUrl: null,
        now: 5,
      })
    ).kind,
  ).toBe('added')
  const path = linkPagePath(meetingUrl)
  const { page } = await open(path, { width: 375, signedIn: true })
  const add = (await page
    .getByRole('link', { name: 'スライドを足す' })
    .boundingBox())!
  expect(add.x).toBeGreaterThanOrEqual(0)
  expect(add.x + add.width).toBeLessThanOrEqual(375)
  expect(add.height).toBeGreaterThanOrEqual(44)
  const card = page.locator(
    '.deck-grid a[href="/view/slides.example/external"]',
  )
  expect(await card.getAttribute('aria-label')).toBe(LONG)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375,
  )
  await card.click()
  await page.waitForURL(TEST_ORIGIN + '/view/slides.example/external')
  expect(await page.getByRole('heading', { level: 1 }).textContent()).toBe(LONG)
  await page.close()
})

test('F46-AC13 F46-AC14 F46-AC16 F46-AC21 F46-AC29 F46-AC46: Given community previews with supported players and plain links at 375px, When a reader follows a cover, Then its viewer opens the provider player', async () => {
  const postUrl = 'https://social.example/@speaker/123'
  const docs = 'https://www.docswell.com/slide/ZPG341/embed'
  const speaker =
    'https://speakerdeck.com/player/0123456789abcdef0123456789abcdef'
  await seedCommunity(env.DB, {
    id: 42,
    handle: 'players',
    links: ['https://players.connpass.com/'],
  })
  for (const [meeting, title, url, playerUrl] of [
    [345, 'Docswell', 'http://docswell.com/s/person/ZPG341-talk', null],
    [345, 'Speaker Deck', 'https://speakerdeck.com/person/talk', speaker],
    [346, 'No player', 'https://speakerdeck.com/person/pending', null],
    [346, 'Custom HTML', 'https://talks.openwebconf.org/slides/', null],
    [347, 'Download', 'https://talks.openwebconf.org/slides.pdf', null],
    [347, 'Invalid stored URL', 'https://speakerdeck.com/person/bad', docs],
    [347, 'Unknown Docswell URL', 'https://www.docswell.com/about', docs],
  ] as const) {
    expect(
      (
        await addExternalTalk(env.DB, {
          meetingUrl: `https://players.connpass.com/event/${meeting}/`,
          url,
          title,
          presenter: '',
          presenterPostUrl: title === 'Docswell' ? postUrl : undefined,
          communityId: 42,
          addedBy: OWNER_ID,
          playerUrl,
          now: 5,
        })
      ).kind,
    ).toBe('added')
  }
  const { page, external } = await open('/@players', {
    width: 375,
  })
  await page.waitForLoadState('networkidle')
  const section = page.locator('main')
  expect(
    await section.getByRole('button', { name: 'ここで見る' }).count(),
  ).toBe(0)
  expect(await section.locator('iframe').count()).toBe(0)
  expect(
    await page
      .locator('link[rel~=preconnect], link[rel~=dns-prefetch]')
      .count(),
  ).toBe(0)
  expect(external).toEqual([])
  const postLink = section.getByRole('link', { name: '発表者の投稿を見る ↗' })
  expect(await postLink.count()).toBe(1)
  const linkBox = (await postLink.boundingBox())!
  expect(linkBox.height).toBeGreaterThanOrEqual(44)
  expect(linkBox.x).toBeGreaterThanOrEqual(0)
  expect(linkBox.x + linkBox.width).toBeLessThanOrEqual(375)
  const cover = section.getByRole('link', { name: 'Docswell', exact: true })
  expect(await cover.getAttribute('href')).toBe(
    '/view/docswell.com/s/person/ZPG341-talk',
  )
  expect(await cover.locator('img[data-cover]').getAttribute('loading')).toBe(
    'lazy',
  )
  await postLink.click()
  const dialog = page.getByRole('dialog')
  expect(await dialog.locator('[data-link-check-url]').textContent()).toBe(
    postUrl,
  )
  expect(await section.locator('iframe').count()).toBe(0)
  await page.keyboard.press('Escape')
  for (const [title, player] of [
    ['Docswell', docs],
    ['Speaker Deck', speaker],
  ]) {
    const cover = section.getByRole('link', { name: title, exact: true })
    const path = await cover.getAttribute('href')
    await cover.click()
    await page.waitForURL(TEST_ORIGIN + path)
    expect(await page.getByRole('heading', { level: 1 }).textContent()).toBe(
      title,
    )
    expect(await page.locator('iframe').getAttribute('src')).toBe(player)
    await expect.poll(() => external.at(-1)).toBe(player)
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(375)
    await page.goBack()
  }
  await page.close()
})

test('F46-AC19 F46-AC21: Given an external slide, When opening its more actions on either listing, Then the report link appears for that slide', async () => {
  const meetingUrl = 'https://menu.connpass.com/event/512/'
  await seedCommunity(env.DB, {
    id: 43,
    handle: 'menu',
    links: ['https://menu.connpass.com/'],
  })
  const added = await addExternalTalk(env.DB, {
    meetingUrl,
    url: 'https://slides.example/menu',
    title: 'Menu slide',
    presenter: '',
    communityId: 43,
    addedBy: OWNER_ID,
    playerUrl: null,
    now: 6,
  })
  if (added.kind !== 'added') throw new Error(added.kind)
  for (const path of ['/link/connpass.com/event/512', '/@menu']) {
    const { page } = await open(path, { width: 375, javaScriptEnabled: false })
    const row = page
      .getByRole('listitem')
      .filter({ has: page.getByRole('link', { name: /Menu slide/ }) })
    const report = row.getByRole('link', { name: '通報する' })
    expect(await report.isVisible()).toBe(false)
    await row.getByLabel('そのほかの操作').press('Enter')
    expect(await report.isVisible()).toBe(true)
    expect(await report.getAttribute('href')).toBe(
      '/reports/external/' + added.id,
    )
    const box = (await report.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(375)
    await page.close()
  }
})

test('F46-AC29: Given a presenter announcement on the community page, When the reader follows it with or without the link check, Then a new tab opens and the listing remains in place', async () => {
  const postUrl = 'https://social.example/announcements/513'
  await seedCommunity(env.DB, {
    id: 44,
    handle: 'announcements',
    links: ['https://posts.connpass.com/'],
  })
  const talk = await addExternalTalk(env.DB, {
    meetingUrl: 'https://posts.connpass.com/event/513/',
    url: 'https://slides.example/513',
    title: 'Announcement slides',
    presenter: '',
    presenterPostUrl: postUrl,
    communityId: 44,
    addedBy: OWNER_ID,
    playerUrl: null,
    now: 1,
  })
  expect(talk.kind).toBe('added')
  const path = '/@announcements'
  for (const javaScriptEnabled of [true, false]) {
    const { page } = await open(path, { javaScriptEnabled, width: 375 })
    const context = page.context()
    try {
      await context.route(postUrl, (route) =>
        route.fulfill({ contentType: 'text/html', body: 'Announcement' }),
      )
      const link = page.getByRole('link', { name: '発表者の投稿を見る ↗' })
      let action = link
      if (javaScriptEnabled) {
        await link.click()
        const dialog = page.getByRole('dialog')
        expect(
          await dialog.locator('[data-link-check-url]').textContent(),
        ).toBe(postUrl)
        expect(context.pages()).toHaveLength(1)
        action = dialog.getByRole('link', { name: '開く' })
        // The confirmation ignores presses while it is still appearing.
        await page.waitForTimeout(600)
      }
      const [tab] = await Promise.all([
        context.waitForEvent('page', { timeout: 3000 }),
        action.click(),
      ])
      await tab.waitForURL(postUrl)
      expect(await tab.locator('body').textContent()).toBe('Announcement')
      expect(await tab.evaluate(() => window.opener)).toBe(null)
      expect(page.url()).toBe(TEST_ORIGIN + path)
      if (javaScriptEnabled)
        await page.getByRole('dialog').waitFor({ state: 'hidden' })
    } finally {
      await context.close()
    }
  }
})
