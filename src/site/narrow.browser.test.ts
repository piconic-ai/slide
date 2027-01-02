import { SETTINGS_PATHS } from './settings-list'
import { openTestBrowser } from '../test-open-browser'
import { afterAll, beforeAll, expect, test } from 'vitest'
import type { Browser, Locator, Page } from 'playwright'
import { drizzle } from 'drizzle-orm/d1'
import { eq } from 'drizzle-orm'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { keepArticle } from '../articles/store'
import { followCommunity } from '../communities/follow-store'
import { seedCommunity, seedTalkLink } from '../communities/test-communities'
import { communities, deployments, profiles } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  seedDeck,
  seedDeployment,
  OWNER_ID,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { pageReady, stylesApplied } from '../test-page-ready'

// The top page is public/index.html from `pnpm build`; CI builds before testing.
const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env

// Words with no place to break, as titles and descriptions sometimes are.
const LONG =
  'Supercalifragilisticexpialidocious_and_a_very_long_unbroken_title_of_slides'
const LONG_JA =
  'とても長い題名のスライドで、折り返さなければ画面の幅をこえてしまうもの'.repeat(
    2,
  )

let browser: Browser
let cookie = ''
beforeAll(async () => {
  await applyMigrations(db)
  // Signing in records the handle "owner".
  cookie = await signIn(env)
  const talk = await seedPublic(db, 'talk', 100, LONG)
  await drizzle(db)
    .update(deployments)
    .set({ description: `${LONG} ${LONG_JA}` })
    .where(eq(deployments.id, talk))
  for (let index = 0; index < 5; index++)
    await seedPublic(db, `more-${index}`, 10 + index, LONG_JA)
  await drizzle(db)
    .insert(profiles)
    .values({
      user_id: OWNER_ID,
      name: 'Owner',
      location: 'Tokyo',
      website: 'https://example.com/me',
    })
    .onConflictDoUpdate({
      target: profiles.user_id,
      set: { website: 'https://example.com/me', location: 'Tokyo' },
    })
  // A community the owner follows, holding five of the owner's slides.
  await seedCommunity(db, {
    id: 61,
    handle: 'kanagawapm',
    name: 'Supercalifragilisticexpialidocious_community_name',
    links: ['https://kanagawapm.connpass.com/'],
    // Run by someone else: the owner's settings and slides stay as they were.
    creator: '999',
  })
  for (const [index, deckId] of [
    'more-0',
    'more-1',
    'more-2',
    'more-3',
    'more-4',
  ].entries())
    await seedTalkLink(db, {
      deckId,
      url: `https://kanagawapm.connpass.com/event/${index + 1}/`,
    })
  await followCommunity(db, { userId: OWNER_ID, communityId: 61, now: 1 })
  // Its description has no place to break; a second community has none.
  await drizzle(db)
    .update(communities)
    .set({ description: `${LONG} ${LONG_JA}` })
    .where(eq(communities.id, 61))
  await seedCommunity(db, {
    id: 62,
    handle: 'hono',
    name: 'Hono',
    links: ['https://hono.connpass.com/'],
    creator: '999',
  })
  // A third community, so three columns can be told from two.
  await seedCommunity(db, {
    id: 63,
    handle: 'denoland',
    name: 'Deno',
    links: ['https://deno.connpass.com/'],
    creator: '999',
  })
  await seedDeck(db, 'draft')
  await keepArticle(db, {
    deckId: 'draft',
    body: '# Notes\n\nWhat I said.',
    status: 'draft',
    citations: [],
    now: 1,
  })
  await seedDeployment(db, 'draft')
  await seedDeployment(db, 'draft', 'failed')
  // A slide whose first upload stopped half way: nothing was received.
  await seedDeck(db, 'empty')
  await seedDeployment(db, 'empty', 'failed')
  browser = await openTestBrowser()
})
afterAll(async () => {
  await browser?.close()
  await platform.dispose()
})

/** A page of the service at the given width, answered by the Worker. */
async function open(path: string, width: number, signedIn: boolean) {
  const page = await browser.newPage({
    viewport: { width, height: 800 },
    locale: 'ja-JP',
  })
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    // Covers and the deck itself are not needed to measure the frame.
    if (url.origin !== TEST_ORIGIN) return route.abort()
    // Miniflare's local proxy refuses an Origin outside its own hostnames.
    const { origin: _origin, ...headers } = await route.request().allHeaders()
    if (signedIn) headers.cookie = cookie
    const response = await server.fetch(new Request(url, { headers }), env)
    await route.fulfill({
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: Buffer.from(await response.arrayBuffer()),
    })
  })
  await page.goto(`${TEST_ORIGIN}${path}`)
  return page
}

async function settled(path: string, width: number, signedIn: boolean) {
  const page = await open(path, width, signedIn)
  await page
    .locator(signedIn ? '.account .avatar' : '.account .sign-in')
    .waitFor()
  if (path === '/') await page.locator('.slide-list a.slide').first().waitFor()
  return page
}

async function atBothWidths(
  page: Page,
  measure: (width: number) => Promise<void>,
) {
  try {
    for (const width of [1280, 375]) {
      await page.setViewportSize({ width, height: 800 })
      await measure(width)
    }
  } finally {
    await page.close()
  }
}

const PAGES: readonly [name: string, path: string, signedIn: boolean][] = [
  ['the top page', '/', false],
  ['the top page, signed in', '/', true],
  ['the viewer', '/@owner/talk', false],
  ['the viewer, signed in', '/@owner/talk', true],
  ['a profile', '/@owner', false],
  ['the communities of a profile', '/@owner/communities', false],
  ['the new communities', '/communities', false],
  ['the list of slides', '/my/slides', true],
  ['one public slide', '/my/slides/talk', true],
  ['one draft slide', '/my/slides/draft', true],
  ['the settings', '/settings', true],
  ...Object.values(SETTINGS_PATHS).map((path): [string, string, boolean] => [
    path,
    path,
    true,
  ]),
]

test.each(PAGES)(
  'F03-AC11 F03-AC305: Given %s with long, unbroken titles on a 375px screen, When it settles, Then nothing runs past the screen, and two quick presses on a button or a link do not enlarge it',
  async (_name, path, signedIn) => {
    const page = await settled(path, 375, signedIn)
    const measured = await page.evaluate(() => {
      // A long title can extend past its visible, clipped box.
      const clippedTitle = (element: Element) => {
        if (
          !element.matches('#title summary span, [data-deck-frame="look"] span')
        )
          return false
        for (let box = element.parentElement; box; box = box.parentElement) {
          if (['hidden', 'clip'].includes(getComputedStyle(box).overflowX))
            return box.getBoundingClientRect().right <= innerWidth + 0.5
        }
        return false
      }
      return {
        scrollWidth: document.documentElement.scrollWidth,
        // What sticks out, to name it when the test fails.
        wide: [...document.querySelectorAll('body *')]
          // A closed menu's items keep a box but are not drawn, and a row
          // that slides sideways by itself (a profile's tabs, the top page's
          // newest people, the slides of a gathering) holds what it hides inside
          // its own box.
          .filter(
            (element) =>
              element.checkVisibility() &&
              element.getBoundingClientRect().right > 375.5 &&
              !element.parentElement?.closest(
                '.profile-tabs, .newcomers, .slide-row',
              ) &&
              // The line of a large name runs on unseen, so that it never breaks.
              !element.matches('.poster-name > * > span') &&
              !clippedTitle(element),
          )
          .map((element) =>
            `${element.tagName.toLowerCase()}.${element.className}`.slice(
              0,
              60,
            ),
          )
          .slice(0, 5),
        // Two presses do not enlarge, two fingers do. No engine here does either as
        // the Safari of a phone does, so read what tells it so, also of what is not
        // shown yet.
        touchedOtherwise: [
          ...document.querySelectorAll('a, button, summary, label'),
        ]
          .filter(
            (element) =>
              getComputedStyle(element).touchAction !== 'manipulation',
          )
          .map((element) => element.outerHTML.slice(0, 60))
          .slice(0, 5),
      }
    })
    expect(measured).toEqual({
      scrollWidth: 375,
      wide: [],
      touchedOtherwise: [],
    })
    await page.close()
  },
  20000,
)

test('F03-AC261: Given addresses that lead nowhere on a 320px screen, When they open in either language, Then the words are on the sheet that is the slide between the two discs, and nothing runs past the screen', async () => {
  const page = await open('/no-such-page', 320, true)
  try {
    for (const path of [
      '/no-such-page',
      '/@nobody',
      '/@owner/none',
      '/my/slides/none',
    ])
      for (const lang of ['ja', 'en']) {
        await page.goto(`${TEST_ORIGIN}${path}?lang=${lang}`)
        const seen = await page.evaluate(() => {
          const box = (element: Element) =>
            element.getBoundingClientRect().toJSON() as DOMRect
          const sheet = document.querySelector('.dead-end-sheet')!
          return {
            scrollWidth: document.documentElement.scrollWidth,
            mark: box(document.querySelector('.dead-end-mark > svg')!),
            sheet: box(sheet),
            words: [...sheet.children].map(box),
          }
        })
        const { mark, sheet, words } = seen
        expect(seen.scrollWidth).toBe(320)
        // The mark is 34 by 27, and the slide in its middle 16 by 9. In a face with
        // wide letters the sheet may be a line or two higher, and is as white there.
        expect(sheet.left).toBeGreaterThanOrEqual(0)
        expect(sheet.left - mark.left).toBeCloseTo((mark.width * 9) / 34, 0)
        expect(sheet.width).toBeCloseTo((mark.width * 16) / 34, 0)
        const higher = sheet.height - mark.height / 3
        expect(higher).toBeGreaterThan(-1)
        expect(higher).toBeLessThan(40)
        expect(words).toHaveLength(3)
        for (const word of words) {
          expect(word.left).toBeGreaterThan(sheet.left)
          expect(word.right).toBeLessThan(sheet.right)
          expect(word.top).toBeGreaterThanOrEqual(sheet.top)
          // White is left between the button and the disc under it.
          expect(word.bottom).toBeLessThan(sheet.bottom - 5)
        }
      }
  } finally {
    await page.close()
  }
}, 20000)

test('F03-AC38 F03-AC252: Given a row of the list of slides at 1280px and 375px, When it settles, Then the name and “edit” are each at least 44px tall to press, and stand with the state in the line of the cover, or on a phone beside it one under the other', async () => {
  const page = await settled('/my/slides', 1280, true)
  await atBothWidths(page, async (width) => {
    const [cover, name, state, edit] = await page.evaluate(() =>
      [
        '.deck-row-cover',
        '.deck-row-name a',
        '.slide-state',
        '.deck-row-edit',
      ].map((selector) =>
        document.querySelector(selector)!.getBoundingClientRect().toJSON(),
      ),
    )
    expect(name.height).toBeGreaterThanOrEqual(44)
    expect(edit.height).toBeGreaterThanOrEqual(44)
    // A name of one letter is as wide to press.
    const short = await page
      .locator('.deck-row-name a')
      .first()
      .evaluate((link) => {
        const whole = link.textContent
        link.textContent = 'あ'
        const { width } = link.getBoundingClientRect()
        link.textContent = whole
        return width
      })
    expect(short).toBeGreaterThanOrEqual(44)
    for (const { left } of [name, state, edit])
      expect(left).toBeGreaterThan(cover.right)
    if (width === 1280) {
      expect(cover.width).toBeGreaterThan(180)
      expect(state.left).toBeGreaterThan(name.right)
      expect(edit.left).toBeGreaterThan(state.right)
      for (const { top, bottom } of [name, state, edit]) {
        expect(top).toBeGreaterThanOrEqual(cover.top)
        expect(bottom).toBeLessThanOrEqual(cover.bottom)
      }
    } else {
      expect(cover.width).toBeGreaterThan(130)
      expect(state.top).toBeGreaterThanOrEqual(name.bottom)
      expect(edit.top).toBeGreaterThanOrEqual(state.bottom)
    }
  })
}, 20000)

/** The rooms between so many marks at the right end of the header, which take no more
 *  than that of its width, in what is painted. */
async function roomsBetween(page: Page, marks: number, width: number) {
  const x = page.viewportSize()!.width - width
  const clip = { x, y: 0, width, height: 64 }
  const picture = (await page.screenshot({ clip })).toString('base64')
  const rooms = await page.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (byte) => byte.charCodeAt(0))
    const image = await createImageBitmap(new Blob([bytes]))
    const canvas = document.createElement('canvas')
    Object.assign(canvas, { width: image.width, height: image.height })
    const paint = canvas.getContext('2d')!
    paint.drawImage(image, 0, 0)
    const isDark = (x: number) => {
      const { data } = paint.getImageData(x, 0, 1, image.height)
      return data.some((part, n) => n % 4 === 0 && part < 128)
    }
    const dark = Array.from({ length: image.width }, (_, x) => x).filter(isDark)
    return dark.slice(1).map((x, n) => x - dark[n]! - 1)
  }, picture)
  // Less is within the button of one who is to sign in.
  const between = rooms.filter((room) => room > 14)
  expect(between).toHaveLength(marks - 1)
  return between
}

/** The globe stands between the logo and the way to upload, for a visitor alone. */
async function expectGlobe(page: Page, isThere: boolean) {
  const globe = page.locator('.language summary')
  const place = await globe.boundingBox()
  if (!isThere) return expect(place).toBeNull()
  expect([place!.width, place!.height]).toEqual([44, 44])
  expect(await globe.locator('span').isVisible()).toBe(false)
  const logo = await boxOf(page, '.site-header .brand')
  expect(logo!.right).toBeLessThanOrEqual(place!.x)
  const upload = await boxOf(page, '.to-upload')
  expect(place!.x + 44).toBeLessThanOrEqual(upload!.left)
}

/** The languages open within a screen of 320px, in the menu of who is signed in or
 *  under the globe, each high enough to press, and close by Escape. In a window that is
 *  too low for all of the menu, they are in sight. */
async function expectLanguages(page: Page, signedIn: boolean) {
  await page.setViewportSize({ width: 320, height: 330 })
  if (signedIn) await page.locator('.account .avatar').click()
  const [row, items] = signedIn
    ? ['.language-row summary', '.account .menu-items']
    : ['.language summary', '.language .menu-items']
  expect(await page.locator(row).getAttribute('aria-label')).toBe(
    '表示言語: 日本語',
  )
  await page.locator(row).click()
  const menu = page.locator(items)
  const opened = await boxOf(page, items)
  expect(opened!.left).toBeGreaterThanOrEqual(18)
  expect(opened!.right).toBeLessThanOrEqual(320 - 18)
  const heights = await menu
    .locator('li')
    .evaluateAll((all) => all.map((one) => one.getBoundingClientRect().height))
  expect(heights).toHaveLength(2)
  expect(Math.min(...heights)).toBeGreaterThanOrEqual(44)
  const lowest = async () =>
    (await boxOf(page, `${items} li:last-child`))!.bottom
  await expect.poll(lowest).toBeLessThanOrEqual(330)
  await page.keyboard.press('Escape')
  expect(await menu.isVisible()).toBe(false)
  // The menu begins at its first line again.
  await page.locator(signedIn ? '.account .avatar' : row).click()
  await expect
    .poll(async () => (await boxOf(page, `${items} :is(a, span)`))!.top)
    .toBeGreaterThanOrEqual(opened!.top)
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 320, height: 800 })
}

test.each([
  ['signed-in', '/settings', true],
  ['signed-out', '/communities', false],
] as const)(
  'F03-AC276, F03-AC220, F03-AC279, F03-AC280: Given the %s header on a 320px screen, When it settles, Then the logo, the way to upload and the languages of a visitor are only their marks and keep their names, all stand evenly apart, the account area has the same size on one line whoever reads, and nothing runs past the screen, nor do the open languages',
  async (_state, path, signedIn) => {
    const page = await settled(path, 320, signedIn)
    try {
      const measured = await page.evaluate(() => {
        const box = (selector: string) =>
          document.querySelector(selector)?.getBoundingClientRect()
        return {
          scrollWidth: document.documentElement.scrollWidth,
          header: Math.round(box('.site-header')?.height ?? 0),
          account: box('.account'),
          brandRight: Math.ceil(box('.site-header .brand')?.right ?? 0),
          // The way in, when signed out: its text must not wrap.
          signInHeight: Math.round(box('.account .sign-in')?.height ?? 0),
        }
      })
      expect(measured.scrollWidth).toBe(320)
      expect(Math.ceil(measured.account?.right ?? 0)).toBeLessThanOrEqual(320)
      // The logo ends before the way to upload, and that before the
      // account area.
      const upload = await page
        .getByRole('link', { name: 'アップロード', exact: true })
        .boundingBox()
      expect([upload?.width, upload?.height]).toEqual([44, 44])
      const word = await page.locator('.to-upload span').boundingBox()
      expect([word?.width, word?.height]).toEqual([1, 1])
      expect(measured.brandRight).toBeLessThanOrEqual(upload?.x ?? 0)
      await expectGlobe(page, !signedIn)
      expect((upload?.x ?? 0) + 44).toBeLessThanOrEqual(
        measured.account?.left ?? 0,
      )
      expect(measured.account?.width).toBe(91)
      for (const room of await roomsBetween(page, 3, signedIn ? 160 : 218))
        expect(Math.abs(room - 22)).toBeLessThanOrEqual(1)
      // One line of the way in, so the header keeps its height.
      expect(measured.header).toBeLessThanOrEqual(69)
      if (!signedIn) expect(measured.signInHeight).toBeLessThanOrEqual(44)
      // The mark is as large as ever, and the name behind it is cut off.
      const brand = page.getByRole('link', {
        name: 'slide.community',
        exact: true,
      })
      const logo = brand.locator('.logo')
      expect((await brand.boundingBox())?.width).toBe(44)
      expect((await logo.boundingBox())?.height).toBeGreaterThan(29)
      await expectLanguages(page, signedIn)
      // The viewer has no way to upload, and room for the name, but goes without it too.
      const viewer = await settled('/@owner/talk', 402, signedIn)
      const mark = viewer.locator('.site-header .brand')
      expect((await mark.boundingBox())?.width).toBe(44)
      for (const room of await roomsBetween(viewer, 2, signedIn ? 110 : 160))
        expect(Math.abs(room - 22)).toBeLessThanOrEqual(1)
      await viewer.close()
      // Nothing moved as it became known who is here: before, the area was empty.
      const before = await page.evaluate(() => {
        const area = document.querySelector('.site-header .account')!
        area.removeAttribute('data-who')
        const upload = document.querySelector('.to-upload')!
        return [area, upload].map((part) => part.getBoundingClientRect().x)
      })
      expect(before).toEqual([measured.account?.x, upload?.x])
      // The name is there on a wide screen.
      await page.setViewportSize({ width: 761, height: 700 })
      expect((await brand.boundingBox())?.width).toBeCloseTo(239, 0)
    } finally {
      await page.close()
    }
  },
  20000,
)

test('F03-AC259, F22-AC45, F52-AC16: Given a draft, When editing at desktop and phone widths, Then the reader view is beside or above the items, the delete label is close to its field and all twelve colour names fit in three columns at 320px', async () => {
  const page = await open('/my/slides/draft?item=delete', 1280, true)
  await atBothWidths(page, async (width) => {
    const look = await boxOf(page, '[data-deck-frame="look"]')
    const items = await boxOf(page, '.edit-items')
    if (width >= 961) {
      expect(look?.right).toBeLessThanOrEqual(items!.left)
      expect(look?.bottom).toBeGreaterThan(items!.top)
    } else {
      expect(look?.bottom).toBeLessThanOrEqual(items!.top)
    }
    const boxes = await page.evaluate(() =>
      [
        'publication',
        'version',
        'title',
        'description',
        'url',
        'colours',
        'article',
        'links',
        'delete',
      ].map((name) => {
        const box = document
          .querySelector(`[data-deck-frame="${name}"]`)!
          .getBoundingClientRect()
        return {
          name,
          left: Math.round(box?.left ?? -1),
          top: Math.round(box?.top ?? -1),
          right: Math.round(box?.right ?? -1),
        }
      }),
    )
    const scrollWidth = await page.evaluate(
      () => document.documentElement.scrollWidth,
    )
    const deleteGap = await gapUnder(
      page,
      'label[for="delete-confirm"]',
      '#delete-confirm',
    )
    expect(deleteGap).toBeLessThanOrEqual(8)
    expect(scrollWidth).toBe(width)
    expect(boxes.every((box) => box.left === boxes[0]?.left)).toBe(true)
    expect(boxes.map((box) => box.top)).toEqual(
      [...boxes.map((box) => box.top)].sort((a, b) => a - b),
    )
    expect(new Set(boxes.map((box) => box.top)).size).toBe(boxes.length)
    if (width > 375) return
    await page.setViewportSize({ width: 320, height: 800 })
    await page.locator('#colours > summary').click()
    expect(
      await page
        .locator('details.edit-item[open]')
        .evaluateAll((items) => items.map((item) => item.id)),
    ).toEqual(['colours'])
    const options = await page.locator('.colour-option').evaluateAll((all) =>
      all.map((option) => {
        const name = document.createRange()
        name.selectNodeContents(option.querySelector('.colour-name')!)
        return {
          left: Math.round(option.getBoundingClientRect().left),
          lines: name.getClientRects().length,
        }
      }),
    )
    expect(new Set(options.map(({ left }) => left)).size).toBe(3)
    expect(options.map(({ lines }) => lines)).toEqual(Array(12).fill(1))
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(320)
  })
}, 20000)

test('F29-AC31: Given a slide with an event link on a 375px screen, When its page settles, Then the kind and “remove” share the first line of the row, the title and site take the whole row under them, and nothing runs past the screen', async () => {
  const page = await open('/my/slides/more-0?item=links', 375, true)
  const row = page.locator('.link-rows .link-row').first()
  const box = async (selector: string) =>
    (await row.locator(selector).first().boundingBox())!
  const [whole, kind, body, remove] = await Promise.all([
    row.boundingBox(),
    box('.link-row-kind'),
    box('.link-row-body'),
    box(':scope > form > button'),
  ])
  expect(Math.abs(kind.y - remove.y)).toBeLessThanOrEqual(8)
  expect(body.y).toBeGreaterThanOrEqual(kind.y + kind.height)
  expect(body.width).toBeGreaterThanOrEqual(whole!.width - 1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375,
  )
}, 20000)

const openMenu = async (full: Locator) => {
  await full.locator('.fullscreen-menu-button').click()
  await full.locator('.fullscreen-menu').waitFor({ state: 'visible' })
}

const chooseItem = async (full: Locator, name: string) => {
  await openMenu(full)
  await full.getByRole('menuitem', { name, exact: true }).click()
}

test('F49-AC5 F49-AC52 F49-AC53 F49-AC54 F49-AC58 F49-AC28 F49-AC30 F49-AC70: Given a phone viewer, When rotating, switching modes through the fullscreen ellipsis menu and going back, Then fullscreen fills the viewport and both exits restore the viewer', async () => {
  const page = await open('/@owner/talk', 390, false)
  try {
    const portrait = { width: 390, height: 844 }
    await page.setViewportSize(portrait)
    await pageReady(page)
    await stylesApplied(page)
    const deck = page.locator('iframe#deck')
    const trigger = page.locator('.viewer-vertical-trigger')
    const vertical = page.locator('.reading-screen')
    const full = page.locator('.fullscreen-screen')
    const enter = vertical.getByRole('button', { name: '全画面' })
    const menuButton = full.locator('.fullscreen-menu-button')
    const leave = full.getByRole('menuitem', {
      name: '縦読み表示に切り替える',
      exact: true,
    })
    const back = full.getByRole('menuitem', {
      name: 'ビューアーに戻る',
      exact: true,
    })
    const original = await deck.boundingBox()
    const url = page.url()
    const length = () => page.evaluate(() => history.length)
    const fullscreenClass = () =>
      page
        .locator('html')
        .evaluate((el) => el.classList.contains('reading-fullscreen'))
    const edges = page.locator('.window-edges')
    const atEdges = () => edges.getAttribute('data-ground')
    const targetSize = async (button: typeof enter) => {
      const box = await button.boundingBox()
      expect(box?.width).toBeGreaterThanOrEqual(44)
      expect(box?.height).toBeGreaterThanOrEqual(44)
    }
    await trigger.click()
    await enter.waitFor()
    const entries = await length()
    await targetSize(enter)
    await enter.click()
    await full.waitFor()
    expect(await vertical.isHidden()).toBe(true)
    expect(await fullscreenClass()).toBe(true)
    expect(await atEdges()).toBe('stage')
    await expect.poll(() => edges.getAttribute('hidden')).not.toBeNull()
    expect(await length()).toBe(entries)
    await openMenu(full)
    await targetSize(leave)
    await targetSize(back)
    await targetSize(menuButton)
    await page.keyboard.press('Escape')
    await full.locator('.fullscreen-menu').waitFor({ state: 'hidden' })
    expect(await page.locator('.reading-page-number').isHidden()).toBe(true)
    for (const size of [portrait, { width: 844, height: 390 }, portrait]) {
      await page.setViewportSize(size)
      await expect
        .poll(() => deck.boundingBox())
        .toEqual({ x: 0, y: 0, ...size })
      await expect
        .poll(async () => {
          const box = await menuButton.boundingBox()
          return box && { ...box, right: box.x + box.width }
        })
        .toMatchObject({ right: size.width - 4, y: 6, width: 44, height: 44 })
    }
    await chooseItem(full, '縦読み表示に切り替える')
    await vertical.waitFor()
    expect(await atEdges()).toBe('page')
    expect(await full.isHidden()).toBe(true)
    expect(await length()).toBe(entries)
    for (const exit of ['button', 'device']) {
      await enter.click()
      await full.waitFor()
      if (exit === 'button') await chooseItem(full, 'ビューアーに戻る')
      else await page.goBack()
      await full.waitFor({ state: 'hidden' })
      expect(await vertical.isHidden()).toBe(true)
      expect(await fullscreenClass()).toBe(false)
      expect(await atEdges()).toBe('page')
      expect(page.url()).toBe(url)
      await expect.poll(() => deck.boundingBox()).toEqual(original)
      if (exit === 'button') await trigger.click()
    }
  } finally {
    await page.close()
  }
}, 20000)

test('F49-AC54: Given a phone deck with frame history, When returning from fullscreen or vertical reading, Then the viewer and deck position are restored', async () => {
  const page = await open('/@owner/talk', 390, false)
  try {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.route('https://*.content.example/**', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<main>Slide</main>',
      }),
    )
    await page.reload()
    await pageReady(page)
    await stylesApplied(page)
    const deck = page.locator('iframe#deck')
    const slide = deck.contentFrame().locator('main')
    await slide.waitFor()
    const original = await deck.boundingBox()
    const full = page.locator('.fullscreen-screen')
    const vertical = page.locator('.reading-screen')
    for (const mode of ['fullscreen', 'vertical']) {
      await page.locator('.viewer-vertical-trigger').click()
      await vertical.getByRole('button', { name: '全画面' }).click()
      await full.waitFor()
      const hash = mode === 'fullscreen' ? '#7' : '#8'
      await slide.evaluate((_, hash) => {
        location.hash = hash
      }, hash)
      await expect.poll(() => slide.evaluate(() => location.hash)).toBe(hash)
      const current = mode === 'vertical' ? vertical : full
      if (mode === 'fullscreen') {
        await chooseItem(full, 'ビューアーに戻る')
      } else {
        await chooseItem(full, '縦読み表示に切り替える')
        await current.getByRole('button', { name: 'ビューアーに戻る' }).click()
      }
      await current.waitFor({ state: 'hidden' })
      expect(await full.isHidden()).toBe(true)
      expect(await vertical.isHidden()).toBe(true)
      await expect
        .poll(() =>
          page
            .locator('html')
            .evaluate((el) => el.classList.contains('reading-fullscreen')),
        )
        .toBe(false)
      await expect.poll(() => deck.boundingBox()).toEqual(original)
    }
  } finally {
    await page.close()
  }
}, 20000)

test.each([1280, 375])(
  'F49-AC8 F49-AC9 F49-AC13: Given a %ipx viewer, When actions appear, Then the visible reading or full screen button has no text and measures at least 44px on each side',
  async (width) => {
    const page = await open('/@owner/talk', width, false)
    try {
      await pageReady(page)
      await stylesApplied(page)
      const button = page.locator(
        width === 375 ? '.viewer-vertical-trigger' : '[data-viewer-fullscreen]',
      )
      await button.waitFor()
      expect((await button.textContent())?.trim()).toBe('')
      const box = await button.boundingBox()
      expect(box?.width).toBeGreaterThanOrEqual(44)
      expect(box?.height).toBeGreaterThanOrEqual(44)
    } finally {
      await page.close()
    }
  },
)

test.each([1280, 375])(
  'F03-AC271, F03-AC272, F03-AC237, F49-AC2: Given the viewer on a %ipx screen, When the reader uses the viewer actions, Then each menu opens alone, says so, stays on the screen, and closes on a press outside or Escape',
  async (width) => {
    const page = await open('/@owner/talk', width, false)
    const actions = page.locator('.viewer-actions')
    const share = actions.locator('details.share-menu')
    const more = actions.locator('details.more-menu')
    await pageReady(page)
    await stylesApplied(page)
    const visible =
      width === 375 ? '.viewer-vertical-trigger' : '.viewer-fullscreen-trigger'
    const hidden =
      width === 375 ? '.viewer-fullscreen-trigger' : '.viewer-vertical-trigger'
    const screens = page.locator('.viewer-screens')
    await screens.locator(visible).waitFor()
    expect(await screens.locator(hidden + ':visible').count()).toBe(0)
    const order = await page
      .locator(
        '.viewer-actions summary:visible, .viewer-screens > button:visible, .viewer-screens .viewer-reading > button:visible, .sticky-trigger:visible',
      )
      .evaluateAll((elements) =>
        elements.map((el) => {
          const copy = el.cloneNode(true) as Element
          for (const part of copy.querySelectorAll('[aria-hidden]'))
            part.remove()
          return el.getAttribute('aria-label') ?? copy.textContent?.trim()
        }),
      )
    // What is done with the slides stands with their author, before them.
    expect(order).toEqual([
      '共有',
      'そのほかの操作',
      width === 375 ? '縦読み' : '全画面',
      '付箋',
    ])
    const expanded = (menu: typeof share) =>
      menu.locator('summary').getAttribute('aria-expanded')
    const onScreen = async (menu: typeof share) => {
      const box = await menu.locator('.menu-items').boundingBox()
      return !!box && box.x >= 0 && box.x + box.width <= width
    }

    await share.locator('summary').click()
    await expect.poll(() => expanded(share)).toBe('true')
    expect(
      await share.getByRole('button', { name: 'URL をコピー' }).isVisible(),
    ).toBe(true)
    expect(await onScreen(share)).toBe(true)

    // Opening the other menu closes this one.
    await more.locator('summary').click()
    await expect.poll(() => expanded(more)).toBe('true')
    await expect.poll(() => expanded(share)).toBe('false')
    const report = more.getByRole('link', { name: '通報する' })
    expect(await report.isVisible()).toBe(true)
    expect(
      await more.getByRole('link', { name: 'この作者をミュート' }).isVisible(),
    ).toBe(true)
    expect((await report.boundingBox())?.height).toBeGreaterThanOrEqual(44)
    expect(await onScreen(more)).toBe(true)

    // Escape closes it and hands the focus back to its button.
    await page.keyboard.press('Escape')
    await expect.poll(() => expanded(more)).toBe('false')
    expect(
      await more
        .locator('summary')
        .evaluate((summary) => summary === document.activeElement),
    ).toBe(true)

    // A press outside closes it.
    await share.locator('summary').click()
    await expect.poll(() => expanded(share)).toBe('true')
    await page
      .locator('.site-header')
      .click({ position: { x: width / 2, y: 4 } })
    await expect.poll(() => expanded(share)).toBe('false')
    expect(await share.locator('.menu-items').isVisible()).toBe(false)

    // Each thing to press is at least 44px tall.
    for (const target of [share.locator('summary'), more.locator('summary')])
      expect((await target.boundingBox())?.height).toBeGreaterThanOrEqual(44)
    await page.close()
  },
  20000,
)

/**
 * Runs in the page: the links that stand alone whose touch area is under
 * 44px, each named with the href and how much of a 44px column around its
 * centre hits the link itself (its drawn box or a layer it lays over it).
 */
function findShortLinks(): string[] {
  const alone = (link: Element) =>
    ![...(link.parentElement?.childNodes ?? [])].some(
      (node) => node.nodeType === 3 && (node.textContent ?? '').trim() !== '',
    )
  const reach = (link: Element) => {
    const box = link.getBoundingClientRect()
    let hits = 0
    for (let dy = -22; dy < 22; dy++) {
      const hit = document.elementFromPoint(
        box.left + box.width / 2,
        box.top + box.height / 2 + dy,
      )
      if (hit && link.contains(hit)) hits++
    }
    return hits
  }
  const short: string[] = []
  for (const link of document.querySelectorAll('main a[href]')) {
    if (!link.checkVisibility() || !alone(link)) continue
    link.scrollIntoView({ block: 'center' })
    if (link.getBoundingClientRect().height >= 44) continue
    const hits = reach(link)
    if (hits < 44) short.push(`${link.getAttribute('href')} reach ${hits}`)
  }
  return short
}

const ALONE_LINKS: readonly [path: string, signedIn: boolean][] = [
  ['/@owner', false],
  ['/settings', true],
  ...Object.values(SETTINGS_PATHS).map((path): [string, boolean] => [
    path,
    true,
  ]),
  ['/my/slides/talk', true],
  ['/@owner/following', false],
]

test.each(ALONE_LINKS)(
  'F03-AC74: Given the standalone links on %s, When they are measured at 1280px and 375px, Then each has a touch area at least 44px tall and the page fits the screen',
  async (path, signedIn) => {
    const page = await settled(path, 1280, signedIn)
    await atBothWidths(page, async (width) => {
      expect(
        await page.evaluate(findShortLinks),
        `${path} at ${width}px`,
      ).toEqual([])
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(width)
    })
  },
  30000,
)

const FOOTER_PAGES: readonly [name: string, path: string, signedIn: boolean][] =
  [
    ['the notifications, with nothing in them', '/notifications', true],
    ['a page that does not exist', '/no-such-page', false],
    ['the help, which scrolls', '/help', false],
    ['the settings', '/settings', true],
    ...Object.values(SETTINGS_PATHS).map((path): [string, string, boolean] => [
      path,
      path,
      true,
    ]),
  ]

test.each(FOOTER_PAGES)(
  'F03-AC76: Given %s, When it settles at 1280px and 375px, Then the footer never overlaps the page and, on a short page, ends at the bottom of the screen',
  async (_name, path, signedIn) => {
    const page = await settled(path, 1280, signedIn)
    await atBothWidths(page, async () => {
      const box = await page.evaluate(() => {
        const main = document.querySelector('main')?.getBoundingClientRect()
        const footer = document
          .querySelector('.site-footer')
          ?.getBoundingClientRect()
        return {
          mainBottom: (main?.bottom ?? 0) + scrollY,
          footerTop: (footer?.top ?? 0) + scrollY,
          footerBottom: (footer?.bottom ?? 0) + scrollY,
          document: document.documentElement.scrollHeight,
          screen: innerHeight,
        }
      })
      expect(box.footerTop).toBeGreaterThanOrEqual(box.mainBottom - 0.5)
      // The footer is the last thing: the page ends where it ends.
      expect(Math.abs(box.footerBottom - box.document)).toBeLessThanOrEqual(1)
      // Short or long, the page is never shorter than the screen.
      expect(box.document).toBeGreaterThanOrEqual(box.screen)
      if (box.mainBottom + (box.footerBottom - box.footerTop) < box.screen)
        expect(Math.abs(box.footerBottom - box.screen)).toBeLessThanOrEqual(1)
    })
  },
  20000,
)

test.each([1280, 375])(
  'F17-AC34, F17-AC35: Given the report form on a %ipx screen, When it settles, Then each reason is a mark beside plain words at least 44px tall, the keyboard picks one, and the framed slides fill the width',
  async (width) => {
    const page = await settled(
      `/reports/new?slide=${encodeURIComponent('/@owner/talk')}`,
      width,
      true,
    )
    const rows = await page.evaluate(() =>
      [...document.querySelectorAll('fieldset.choices label.choice')].map(
        (label) => {
          const mark = label.querySelector('input')?.getBoundingClientRect()
          const words = label.querySelector('span')
          const text = words?.getBoundingClientRect()
          return {
            height: label.getBoundingClientRect().height,
            weight: getComputedStyle(label).fontWeight,
            beside: Boolean(
              mark &&
              text &&
              mark.right <= text.left + 0.5 &&
              mark.top < text.bottom &&
              mark.bottom > text.top,
            ),
          }
        },
      ),
    )
    for (const row of rows) {
      expect(row.beside).toBe(true)
      expect(row.weight).toBe('400')
      expect(row.height).toBeGreaterThanOrEqual(44)
    }
    // Tab reaches the group; the arrow keys choose within it.
    await page.locator('input[name="reason"]').first().focus()
    await page.keyboard.press('ArrowDown')
    expect(
      await page.evaluate(
        () =>
          document.querySelector<HTMLInputElement>(
            'input[name="reason"]:checked',
          )?.value,
      ),
    ).toBe('rights')
    const layout = await page.evaluate(() => ({
      frame: document
        .querySelector('.report-slide iframe')
        ?.getBoundingClientRect().width,
      column: document
        .querySelector('form[action="/reports"]')
        ?.getBoundingClientRect().width,
      scroll: document.documentElement.scrollWidth,
    }))
    expect(layout.frame).toBeGreaterThan(0)
    expect(layout.frame).toBe(layout.column)
    expect(layout.scroll).toBe(width)
    await page.close()
  },
  20000,
)

/** The gap between a label and the field under it, in pixels. */
const gapUnder = (page: Page, label: string, field: string) =>
  page.evaluate(
    ([labelSelector, fieldSelector]) => {
      const top = document
        .querySelector(labelSelector!)
        ?.getBoundingClientRect()
      const next = document
        .querySelector(fieldSelector!)
        ?.getBoundingClientRect()
      return Math.round((next?.top ?? 0) - (top?.bottom ?? 0))
    },
    [label, field],
  )

test.each([1280, 375])(
  'F27-AC38: Given the add form of related links on a %ipx screen, When it settles, Then each label is as near its field as in the settings, and nothing runs past the screen',
  async (width) => {
    const settings = await open('/settings/account', width, true)
    const wanted = await gapUnder(
      settings,
      'label[for="leave-confirm"]',
      '#leave-confirm',
    )
    await settings.close()
    const page = await open('/my/slides/talk', width, true)
    for (const id of ['link-url', 'link-title'])
      expect(await gapUnder(page, `label[for="${id}"]`, `#${id}`)).toBe(wanted)
    expect(wanted).toBeLessThanOrEqual(8)
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width)
    await page.close()
  },
  20000,
)

/** The box of an element in page coordinates, or null. */
const boxOf = (page: Page, selector: string) =>
  page.evaluate((query) => {
    const box = document.querySelector(query)?.getBoundingClientRect()
    return box
      ? {
          top: box.top + scrollY,
          bottom: box.bottom + scrollY,
          left: box.left,
          right: box.right,
          height: box.height,
          middle: box.top + scrollY + box.height / 2,
        }
      : null
  }, selector)

/** How the way back to the page that this one belongs to is drawn. */
const wayBack = (page: Page) =>
  page.evaluate(() => {
    const link = document.querySelector('.back-link')!
    const at = link.getBoundingClientRect()
    const header = document.querySelector('.site-header')!
    const style = getComputedStyle(link)
    const arrow = getComputedStyle(link, '::before')
    return {
      left: Math.round(at.left),
      underHeader: Math.round(at.top - header.getBoundingClientRect().bottom),
      roomToPress: at.height >= 44,
      underline: style.textDecorationLine,
      words: `${style.fontWeight} ${style.fontSize}`,
      arrow: `${arrow.content} ${arrow.width} ${arrow.borderWidth} ${arrow.transform}`,
    }
  })

test('F02-AC74 and F02-AC79: Given a draft, When editing on desktop and phone, Then publication contains the state, date and one publish button, the desktop drop zone is at most 96px tall, and on the narrowest phone the longest words, the help and an address have their room', async () => {
  const page = await open('/my/slides/draft', 1280, true)
  await atBothWidths(page, async (width) => {
    const row = page.locator(
      '[data-deck-frame="publication"] .version-line[data-version-row="unpublished"]',
    )
    expect(await row.locator('.status-chip').innerText()).toBe(
      'まだ公開していません',
    )
    expect(await row.locator('.edit-row-note').innerText()).toMatch(
      /\d+月\d+日の版/,
    )
    expect(await row.getByRole('button').allInnerTexts()).toEqual(['公開する'])
    // The tag is one line high, or it is no longer a tag.
    expect(
      (await row.locator('.status-chip').boundingBox())!.height,
    ).toBeLessThan(32)
    const bounds = (await row.boundingBox())!
    for (const selector of ['.status-chip', 'time', 'button']) {
      const part = (await row.locator(selector).boundingBox())!
      expect(part.x).toBeGreaterThanOrEqual(bounds.x)
      expect(part.x + part.width).toBeLessThanOrEqual(bounds.x + bounds.width)
    }
    if (width === 1280) {
      const zone = await boxOf(page, '[data-deck-frame="version"] .drop-zone')
      expect(zone?.height).toBeLessThanOrEqual(96)
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width)
  })

  // The longest words, and an address, on the narrowest phone.
  const at = async (path: string) => {
    const narrow = await open(path, 320, true)
    const scrollWidth = () =>
      narrow.evaluate(() => document.documentElement.scrollWidth)
    return { narrow, scrollWidth }
  }
  await seedPublic(db, 'stopped', 1, 'Stopped')
  await db
    .prepare(
      "UPDATE decks SET paused_at = 5, resume_deployment_id = public_deployment_id, public_deployment_id = NULL WHERE id = 'stopped'",
    )
    .run()
  await seedDeck(db, 'elsewhere')
  await db
    .prepare(
      "INSERT INTO external_slides (deck_id, source_url, normalized_url, title, published_at) VALUES ('elsewhere', 'https://slides.example/talk', 'https://slides.example/talk', 'Elsewhere', 5)",
    )
    .run()
  try {
    const stopped = await at('/my/slides/stopped?lang=en')
    expect(
      await stopped.narrow
        .locator('[data-deck-frame="publication"] .status-chip')
        .innerText(),
    ).toBe('Publishing is stopped')
    expect(await stopped.scrollWidth()).toBe(320)
    const help = await stopped.narrow
      .locator('[data-deck-frame="publication"] .help-mark')
      .boundingBox()
    expect([help?.width, help?.height]).toEqual([44, 44])
    await stopped.narrow.close()

    const elsewhere = await at('/my/slides/elsewhere')
    const address = elsewhere.narrow.locator('[data-deck-frame="share-url"]')
    await address.getByRole('button').waitFor()
    expect(
      await address.locator('input').evaluate((field) => field.clientWidth),
    ).toBeGreaterThan(100)
    expect(await elsewhere.scrollWidth()).toBe(320)
    await elsewhere.narrow.close()
  } finally {
    for (const id of ['stopped', 'elsewhere'])
      await db
        .prepare(
          'UPDATE decks SET deleted_at = 1, resume_deployment_id = NULL, paused_at = NULL WHERE id = ?',
        )
        .bind(id)
        .run()
  }
}, 20000)

test.each([1280, 375])(
  'F02-AC79: Given a slide whose first upload never arrived, on a %ipx screen, When its page opens, Then the slide frame has no rows and a drop zone 160px high or more, and nothing runs past the screen',
  async (width) => {
    const page = await open('/my/slides/empty', width, true)
    expect(
      await page
        .locator(
          '[data-deck-frame="publication"], .version-line[data-version-row]',
        )
        .count(),
    ).toBe(0)
    const zone = await boxOf(page, '[data-deck-frame="version"] .drop-zone')
    expect(zone?.height).toBeGreaterThanOrEqual(160)
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width)
    await page.close()
  },
  20000,
)

test.each([1280, 375])(
  'F22-AC62: Given a slide never published on a %ipx screen, When its page opens, Then the URL frame is one small row with a summary of 44px or more, a press opens the field after the start of the URL inside the frame, and nothing runs past the screen',
  async (width) => {
    const page = await open('/my/slides/draft', width, true)
    const frame = page.locator('[data-deck-frame="url"]')
    expect(await frame.locator('#url-name').isVisible()).toBe(false)
    const summary = frame.locator('summary')
    expect((await summary.boundingBox())?.height).toBeGreaterThanOrEqual(44)
    // One row: under twice as tall as the link it holds.
    expect((await boxOf(page, '[data-deck-frame="url"]'))?.height).toBeLessThan(
      2 * ((await summary.boundingBox())?.height ?? 0),
    )
    await summary.click()
    expect(await frame.locator('#url-name').isVisible()).toBe(true)
    const field = await page.evaluate(() => {
      const box = (selector: string) =>
        document.querySelector(selector)?.getBoundingClientRect()
      const wrap = box('.prefixed-field')
      const frame = box('[data-deck-frame="url"]')
      return {
        inside: (wrap?.right ?? 0) <= (frame?.right ?? 0),
        inputWidth: box('#url-name')?.width ?? 0,
      }
    })
    expect(field.inside).toBe(true)
    expect(field.inputWidth).toBeGreaterThanOrEqual(80)
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width)
    await page.close()
  },
  20000,
)

test.each([1280, 375])(
  'F02-AC65, F03-AC298 and F26-AC106: Given the slide’s page and the article’s page on a %ipx screen, When they settle, Then the way back is the same on both, 16px under the header’s line, and the article’s viewer button has its middle within 1px of it',
  async (width) => {
    const deck = await open('/my/slides/draft', width, true)
    const header = (await boxOf(deck, '.site-header'))?.bottom ?? 0
    const back = await boxOf(deck, '.deck-page .back-link')
    expect(Math.abs((back?.top ?? 0) - header - 16)).toBeLessThanOrEqual(1)
    const drawn = await wayBack(deck)
    expect(drawn).toMatchObject({ roomToPress: true, underline: 'none' })
    expect(drawn.arrow).toMatch(/^"" [1-9]/)
    await deck.close()

    const article = await open('/my/slides/draft/article', width, true)
    expect(await wayBack(article)).toEqual(drawn)
    const articleHeader = (await boxOf(article, '.site-header'))?.bottom ?? 0
    const articleBack = await boxOf(article, '.article-top .back-link')
    const articleButton = await boxOf(article, '.article-top button')
    expect(articleButton).toBeTruthy()
    // The button is not stuck to the line: it sits as far below it as the
    // slide's page puts its first row.
    expect(
      Math.abs((articleButton?.top ?? 0) - articleHeader - 16),
    ).toBeLessThanOrEqual(1)
    if (width === 1280)
      expect(
        Math.abs((articleButton?.middle ?? 99) - (articleBack?.middle ?? 0)),
      ).toBeLessThanOrEqual(1)
    expect(
      await article.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width)
    await article.close()
    // Beside the list of the settings there is nothing to go back to.
    if (width === 1280) return
    const settings = await settled('/settings/notifications', width, true)
    await stylesApplied(settings)
    expect(await wayBack(settings)).toEqual(drawn)
    await settings.close()
  },
  20000,
)

test.each([1280, 375])(
  'F26-AC127: Given an empty article or a draft on a %ipx screen, When editing, Then the article row shows its state and actions without horizontal overflow',
  async (width) => {
    for (const [slug, draft] of [
      ['more-0', false],
      ['draft', true],
    ] as const) {
      const page = await open('/my/slides/' + slug, width, true)
      const row = page.locator('[data-deck-frame="article"]')
      expect(await row.locator('h2').innerText()).toBe('記事')
      const body = row.locator('.edit-row-body')
      expect(await body.getByRole('link').allInnerTexts()).toEqual([
        draft ? '記事を編集する' : '記事を書く',
      ])
      expect(await body.getByRole('button').allInnerTexts()).toEqual(
        draft ? ['記事を公開する'] : [],
      )
      if (draft) {
        expect(await body.locator('.status-chip:visible').innerText()).toBe(
          '下書き',
        )
        expect(await body.innerText()).toMatch(/1月1日.*\d+\s*(?:文字|字)/s)
      } else {
        expect(await body.innerText()).toContain('まだありません')
        expect(await body.locator('.status-chip').count()).toBe(0)
      }
      expect(await row.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(
        0,
      )
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(width)
      if (width === 375) {
        await page.setViewportSize({ width: 320, height: 800 })
        expect(
          await row.evaluate((el) => el.scrollWidth - el.clientWidth),
        ).toBe(0)
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBe(320)
      }
      await page.close()
    }
  },
  20000,
)

test('F21-AC66: Given a profile opened on its last tab on a 375px screen, When it settles and the tabs are gone through with the keyboard, Then the six tabs stand on one row that alone slides, the open tab and each one reached are in its view, and the page does not run past the screen', async () => {
  const page = await settled('/@owner/cited', 375, false)
  const tabs = page.locator('.profile-tabs a')
  expect(await tabs.count()).toBe(6)
  const inView = (index: number) =>
    tabs.nth(index).evaluate((tab) => {
      const row = tab.parentElement?.getBoundingClientRect()
      const box = tab.getBoundingClientRect()
      return (
        row !== undefined &&
        box.left >= row.left - 0.5 &&
        box.right <= row.right + 0.5
      )
    })
  // The row moves once its component has started, and again when the links
  // change width with the faces of the service.
  await expect.poll(() => inView(5), { timeout: 5000 }).toBe(true)
  const measured = await page.evaluate(() => {
    const row = document.querySelector('.profile-tabs')
    const tops = [...document.querySelectorAll('.profile-tabs a')].map((tab) =>
      Math.round(tab.getBoundingClientRect().top),
    )
    return {
      rows: new Set(tops).size,
      slides: row !== null && row.scrollWidth > row.clientWidth,
      moved: row !== null && row.scrollLeft > 0,
      page: document.documentElement.scrollWidth,
      pageLeft: window.scrollX,
    }
  })
  expect(measured).toEqual({
    rows: 1,
    slides: true,
    moved: true,
    page: 375,
    pageLeft: 0,
  })
  expect(await tabs.nth(5).getAttribute('aria-current')).toBe('page')

  await tabs.nth(0).focus()
  expect(await inView(0)).toBe(true)
  for (let index = 1; index < 6; index++) {
    await page.keyboard.press('Tab')
    expect(
      await tabs.nth(index).evaluate((tab) => tab === document.activeElement),
    ).toBe(true)
    expect(await inView(index)).toBe(true)
  }
  expect(await page.evaluate(() => window.scrollX)).toBe(0)
  await page.close()
}, 20000)

/**
 * Adds what the page looked like to a failed check of the tab row, so a
 * failure that only CI shows says whether the stylesheet applied, which
 * element was read and how it changed a moment later. It only reads: the
 * verdict is the original error (#1138).
 */
async function withTabsState(page: Page, path: string, error: unknown) {
  const read = () =>
    page.evaluate(() => {
      const navs = [...document.querySelectorAll('nav[data-profile-tabs]')]
      return {
        path: location.pathname,
        navs: navs.map((nav) => ({
          display: getComputedStyle(nav).display,
          className: nav.className,
          connected: nav.isConnected,
          current: nav
            .querySelector('[aria-current="page"]')
            ?.getAttribute('href'),
        })),
        links: [
          ...document.querySelectorAll<HTMLLinkElement>('link[rel=stylesheet]'),
        ].map((link) => ({
          href: link.getAttribute('href'),
          loaded: link.sheet !== null,
          service: link.hasAttribute('data-service-stylesheet'),
        })),
        rules: [...document.styleSheets].map((sheet) => {
          try {
            return sheet.cssRules.length
          } catch {
            return -1
          }
        }),
        readyState: document.readyState,
      }
    })
  const detail = await read()
    .then(async (now) => {
      await page.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          ),
      )
      return JSON.stringify({ clicked: path, now, later: await read() })
    })
    .catch((reason) => `the page could not be read: ${reason}`)
  if (error instanceof Error) error.message += `\ntabs: ${detail}`
  return error
}

test('F03-AC254: Given an author at 1280px and at 375px, When they open the settings, press a name in the list and go back, Then the list stands beside what is open, or each has the whole screen of the phone', async () => {
  for (const width of [1280, 375]) {
    const wide = width === 1280
    const page = await settled('/settings', width, true)
    try {
      await stylesApplied(page)
      const list = page.locator('.settings-list')
      expect(await list.isVisible()).toBe(true)
      expect(await page.locator('#profile').isVisible()).toBe(wide)
      expect(await list.innerText()).toContain('お知らせ')
      expect((await list.innerText()).includes('(表示中)')).toBe(wide)

      await list.getByRole('link', { name: 'お知らせ' }).click()
      const notices = page.locator('#notifications')
      await notices.waitFor()
      await stylesApplied(page)
      expect(new URL(page.url()).pathname).toBe('/settings/notifications')
      expect(await list.isVisible()).toBe(wide)
      if (wide) {
        const [names, open] = await Promise.all([
          list.boundingBox(),
          notices.boundingBox(),
        ])
        expect(names!.x + names!.width).toBeLessThanOrEqual(open!.x)
      }

      await page.locator('.settings-title a').click()
      await page.waitForURL(`${TEST_ORIGIN}/settings`)
      await list.waitFor()
      expect(await notices.count()).toBe(0)
      if (!wide) continue
      // What is not saved stays in sight when the window gets narrow (F28-AC129).
      await page
        .locator('#bio [data-give-up]:not([hidden])')
        .waitFor({ state: 'attached' })
      await page.locator('#bio > summary').click()
      await page.keyboard.type('Not saved')
      await page.setViewportSize({ width: 375, height: 800 })
      expect(await page.locator('#profile-bio').isVisible()).toBe(true)
      expect(await list.isVisible()).toBe(true)
    } finally {
      await page.close()
    }
  }
}, 20000)

test.each([375, 1280])(
  'F21-AC9, F21-AC66: Given a direct profile at %ipx, When a reader leaves and returns through the people tabs, Then the styled header, current link and cover fallback remain usable',
  async (width) => {
    const page = await settled('/@owner', width, false)
    try {
      const tabs = page.getByRole('navigation', {
        name: 'プロフィールの切り替え',
      })
      const css = page.locator('link[data-service-stylesheet]')
      const stylesheet = await css.getAttribute('href')
      expect(stylesheet).toMatch(/\/components\/assets\/app\.[a-f\d]+\.css$/)
      const initial = page.locator('.portrait-initial')
      await expect.poll(() => initial.innerText()).toMatch(/\S/)
      await page.route('**/covers/**', (route) =>
        route.fulfill({ status: 404, body: '' }),
      )
      await page.reload()
      const firstCover = page.locator('.deck-cover').first()
      await firstCover.scrollIntoViewIfNeeded()
      await expect
        .poll(() =>
          firstCover
            .locator('img[data-cover]')
            .evaluate((image) => image.hasAttribute('hidden')),
        )
        .toBe(true)
      expect(await firstCover.locator('.deck-cover-name').isVisible()).toBe(
        true,
      )
      for (const path of [
        '/@owner/followers',
        '/@owner/following',
        '/@owner',
      ]) {
        await tabs.locator(`a[href="${path}"]`).click()
        await expect
          .poll(() =>
            tabs.locator('[aria-current="page"]').getAttribute('href'),
          )
          .toBe(path)
        // Each tab loads a new document, whose tabs can be current before
        // its stylesheet applies (#1138).
        await stylesApplied(page)
        expect(await css.count()).toBe(1)
        expect(await css.getAttribute('href')).toBe(stylesheet)
        try {
          expect(
            await tabs.evaluate((nav) => getComputedStyle(nav).display),
          ).toBe('flex')
        } catch (error) {
          throw await withTabsState(page, path, error)
        }
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBeLessThanOrEqual(width)
        if (path !== '/@owner')
          expect(await page.locator('.people').isVisible()).toBe(true)
      }
      expect(await page.locator('.published .slide-list > li').count()).toBe(6)
    } finally {
      await page.close()
    }
  },
)

test('F21-AC66: Given an older profile document, When the current shared script starts, Then its selected tab remains visible without a component module', async () => {
  const page = await browser.newPage({ viewport: { width: 375, height: 800 } })
  try {
    await page.route(`${TEST_ORIGIN}/legacy-profile`, (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><style>.profile-tabs{display:flex;width:220px;overflow-x:auto}.profile-tabs a{flex:0 0 160px}</style><nav class="profile-tabs"><a href="#first">First</a><a href="#second">Second</a><a href="#last" aria-current="page">Last</a></nav><script defer src="/share.js"></script>`,
      }),
    )
    await page.route(`${TEST_ORIGIN}/share.js`, async (route) => {
      const response = await server.fetch(
        new Request(route.request().url()),
        env,
      )
      await route.fulfill({
        status: response.status,
        contentType: 'text/javascript',
        body: await response.text(),
      })
    })
    await page.goto(`${TEST_ORIGIN}/legacy-profile`)
    await expect
      .poll(() =>
        page.locator('.profile-tabs').evaluate((row) => row.scrollLeft),
      )
      .toBeGreaterThan(0)
    const tab = page.locator('[aria-current="page"]')
    expect(
      await tab.evaluate(
        (link) =>
          link.getBoundingClientRect().right <=
          link.parentElement!.getBoundingClientRect().right,
      ),
    ).toBe(true)
  } finally {
    await page.close()
  }
})

test('F31-AC20: Given the communities tab on a 375px screen, When it settles, Then the newest slides of a community stand in one row, its name is no larger than that of the person, and the page does not run past the screen', async () => {
  const tab = await settled('/@owner/communities', 375, false)
  const { tops, names } = await tab.evaluate(() => ({
    tops: [...document.querySelectorAll('.poster-slides .slide')].map((slide) =>
      Math.round(slide.getBoundingClientRect().top),
    ),
    names: ['h1.poster-name > *', '.poster > .poster-name > *'].map((name) =>
      parseFloat(getComputedStyle(document.querySelector(name)!).fontSize),
    ),
  }))
  expect(tops).toHaveLength(4)
  expect(new Set(tops).size).toBe(1)
  expect(names[1]).toBeLessThanOrEqual(names[0]!)
  expect(await tab.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375,
  )
  await tab.close()
}, 20000)

test('F03-AC171, F30-AC99: Given the list of communities at 1280px and 375px, When it settles, Then each is a line of its logo, its name and its "+", as large as the line has room for, and nothing runs past the screen', async () => {
  const page = await settled('/communities', 1280, false)
  await atBothWidths(page, async (width) => {
    const lines = await page.evaluate(() =>
      [...document.querySelectorAll('.community-names > li')].map((line) => {
        const words = line.querySelector('a > :last-child')!
        const [link, logo, plus] = [
          'a',
          '.community-logo',
          '.follow-offer',
        ].map((part) => line.querySelector(part)!.getBoundingClientRect())
        const name = words.getBoundingClientRect()
        return {
          top: Math.round(line.getBoundingClientRect().top),
          inOrder: logo!.right <= name.left && name.right <= plus!.left,
          size: parseFloat(getComputedStyle(words).fontSize),
          press: Math.min(plus!.width, plus!.height, link!.width, link!.height),
        }
      }),
    )
    expect(lines, `${width}`).toHaveLength(3)
    expect(new Set(lines.map(({ top }) => top)).size).toBe(3)
    for (const { inOrder, size, press } of lines) {
      expect(inOrder).toBe(true)
      expect(size).toBeGreaterThanOrEqual(24)
      expect(size).toBeLessThanOrEqual(width === 1280 ? 62 : 34)
      expect(press).toBeGreaterThanOrEqual(44)
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width)
  })
}, 20000)

test('F49-AC3 F49-AC4 F49-AC13 F49-AC18 F49-AC71: Given a narrow viewer, When reading opens and scrolls, Then the header stays fixed and either back action returns to the same URL', async () => {
  const page = await open('/@owner/talk', 375, false)
  try {
    await pageReady(page)
    await stylesApplied(page)
    const url = page.url()
    const trigger = page.getByRole('button', { name: '縦読み' })
    const back = page.getByRole('button', { name: 'ビューアーに戻る' })
    const screen = page.locator('.reading-screen')
    await trigger.click()
    await screen.waitFor()
    expect(page.url()).toBe(url)
    expect(await back.evaluate((el) => el === document.activeElement)).toBe(
      true,
    )
    const backBox = await back.boundingBox()
    expect(backBox?.width).toBeGreaterThanOrEqual(44)
    expect(backBox?.height).toBeGreaterThanOrEqual(44)
    const header = screen.locator('header')
    const top = (await header.boundingBox())?.y
    const scroll = await screen.locator('.reading-pages').evaluate((el) => {
      const filler = document.createElement('div')
      for (let i = 0; i < 200; i++)
        filler.appendChild(document.createElement('br'))
      el.appendChild(filler)
      el.scrollTop = 300
      return el.scrollTop
    })
    expect(scroll).toBeGreaterThan(0)
    expect((await header.boundingBox())?.y).toBe(top)
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true)
    await back.click()
    await screen.waitFor({ state: 'hidden' })
    expect(page.url()).toBe(url)
    expect(await trigger.evaluate((el) => el === document.activeElement)).toBe(
      true,
    )
    await trigger.click()
    await screen.waitFor()
    await page.goBack()
    await screen.waitFor({ state: 'hidden' })
    expect(page.url()).toBe(url)
  } finally {
    await page.close()
  }
}, 20000)

test('F49-AC16 F49-AC17 F49-AC18: Given a phone viewer, When the total changes during reading, Then uncaptioned frames fit one column and close together', async () => {
  const page = await open('/@owner/talk', 390, false)
  try {
    await page.setViewportSize({ width: 390, height: 844 })
    await pageReady(page)
    await stylesApplied(page)
    await page.route('https://*.content.example/**', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: `<script>
      addEventListener('message',event=>{
        if(event.source===parent && event.data?.type==='slide:reading' && event.data.mode==='vertical') document.title='Reading'
      })
      parent.postMessage({type:'slide:page',page:1},'*')
    </script>`,
      }),
    )
    const trigger = page.getByRole('button', { name: '縦読み' })
    await trigger.click()
    const pages = page.locator('.reading-pages')
    const frames = pages.locator('iframe')
    await expect.poll(() => frames.count()).toBe(1)
    await frames
      .first()
      .contentFrame()
      .locator('title')
      .waitFor({ state: 'attached' })
    await expect
      .poll(() => frames.first().contentFrame().locator('title').textContent())
      .toBe('Reading')
    const total = (n: number) =>
      page.locator('.viewer').evaluate((viewer, n) => {
        viewer.setAttribute('data-slide-total', String(n))
        viewer.dispatchEvent(new Event('viewer-page-changed'))
      }, n)
    await total(4)
    await expect.poll(() => frames.count()).toBe(4)
    expect((await pages.innerText()).trim()).toBe('')
    const boxes = await frames.evaluateAll((elements) =>
      elements.map((el) => {
        const { left, right, bottom, top } = el.getBoundingClientRect()
        return { left, right, bottom, top }
      }),
    )
    for (const [index, box] of boxes.entries()) {
      expect(box.left).toBe(boxes[0].left)
      expect(box.left).toBeGreaterThanOrEqual(0)
      expect(box.right).toBeLessThanOrEqual(390)
      if (index) expect(box.top).toBeGreaterThanOrEqual(boxes[index - 1].bottom)
    }
    await total(2)
    await expect.poll(() => frames.count()).toBe(2)
    await page.getByRole('button', { name: 'ビューアーに戻る' }).click()
    await expect.poll(() => frames.count()).toBe(0)
    expect(await page.locator('#deck').count()).toBe(1)
    await trigger.click()
    await expect.poll(() => frames.count()).toBe(2)
    expect(await frames.first().getAttribute('title')).toBe('1 ページ目')
  } finally {
    await page.close()
  }
})

test('F49-AC48: Given a phone viewer whose deck has 1000 pages, When reading opens and the reader scrolls to the middle and the end, Then only the frames near the screen exist', async () => {
  const page = await open('/@owner/talk', 390, false)
  try {
    await page.setViewportSize({ width: 390, height: 844 })
    await pageReady(page)
    await stylesApplied(page)
    await page.route('https://*.content.example/**', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: `<script>parent.postMessage({type:'slide:page',page:1},'*')</script>`,
      }),
    )
    await page.getByRole('button', { name: '縦読み' }).click()
    const pages = page.locator('.reading-pages')
    const boxes = pages.locator('.reading-page')
    const frames = pages.locator('iframe.reading-frame')
    const total = (n: number) =>
      page.locator('.viewer').evaluate((viewer, n) => {
        viewer.setAttribute('data-slide-total', String(n))
        viewer.dispatchEvent(new Event('viewer-page-changed'))
      }, n)
    await total(1000)
    await expect.poll(() => boxes.count()).toBe(1000)

    const frameTitles = () =>
      frames.evaluateAll((elements) =>
        elements.map((el) => el.getAttribute('title')),
      )
    const expectFramesNear = (pageNumber: number) =>
      expect.poll(frameTitles).toSatisfy(
        (titles: (string | null)[]) =>
          titles.length >= 1 &&
          titles.length <= 20 &&
          titles.includes(`${pageNumber} ページ目`) &&
          // F49-AC51 retains up to 10 previously shown frames, so nearer frames displace page 1 by page 1000.
          (pageNumber < 1000 || !titles.includes('1 ページ目')),
      )
    await expectFramesNear(1)
    await pages.evaluate((el) => {
      el.scrollTop =
        el.querySelectorAll<HTMLElement>('.reading-page')[499].offsetTop
    })
    await expectFramesNear(500)
    await pages.evaluate((el) => {
      el.scrollTop = el.scrollHeight
    })
    await expectFramesNear(1000)
    expect(await boxes.count()).toBe(1000)
  } finally {
    await page.close()
  }
})

test('F49-AC51: Given a phone viewer whose deck has 1000 pages, When the reader scrolls down a few pages and back to the top, Then the frames that were shown stay the same elements', async () => {
  const page = await open('/@owner/talk', 390, false)
  try {
    await page.setViewportSize({ width: 390, height: 844 })
    await pageReady(page)
    await stylesApplied(page)
    await page.route('https://*.content.example/**', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: `<script>parent.postMessage({type:'slide:page',page:1},'*')</script>`,
      }),
    )
    await page.getByRole('button', { name: '縦読み' }).click()
    const pages = page.locator('.reading-pages')
    const boxes = pages.locator('.reading-page')
    const frames = pages.locator('iframe.reading-frame')
    const total = (n: number) =>
      page.locator('.viewer').evaluate((viewer, n) => {
        viewer.setAttribute('data-slide-total', String(n))
        viewer.dispatchEvent(new Event('viewer-page-changed'))
      }, n)
    await total(1000)
    await expect.poll(() => boxes.count()).toBe(1000)

    const frame = (n: number) =>
      frames.and(page.getByTitle(`${n} ページ目`, { exact: true }))
    await expect.poll(() => frame(2).count()).toBe(1)
    await expect.poll(() => frame(1).count()).toBe(1)
    await frames.evaluateAll((elements) => {
      for (const el of elements) el.setAttribute('data-kept', '1')
    })
    await pages.evaluate((el) => {
      el.scrollTop =
        el.querySelectorAll<HTMLElement>('.reading-page')[7].offsetTop
    })
    await expect.poll(() => frame(8).count()).toBe(1)
    await pages.evaluate((el) => {
      el.scrollTop = 0
    })
    await expect.poll(() => frame(1).count()).toBe(1)
    for (const n of [1, 2]) {
      await expect.poll(() => frame(n).getAttribute('data-kept')).toBe('1')
    }
  } finally {
    await page.close()
  }
})
