import { drizzle } from 'drizzle-orm/d1'
import type { Browser, Page } from 'playwright'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { addExternalTalk } from '../communities/external-talk-store'
import { seedCommunity, seedTalkLink } from '../communities/test-communities'
import { accounts, profiles } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { openPage } from '../drops/test-browser'
import {
  OWNER_ID,
  seedPublic,
  signIn,
  testEnv,
} from '../publication/test-support'
import { openTestBrowser } from '../test-open-browser'
import { facesLoaded } from '../test-page-ready'
import { getPlatformProxy } from '../test-platform'
import { linkPagePath } from './link-address'

// The stylesheet is from `pnpm build`; CI builds before testing.
const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const orm = drizzle(db)
const env = testEnv(platform.env)
const BOB = '2'
const POLL = { timeout: 10_000 }

/** A gathering of a community, one of a group that has none, and one of no group. */
const MEETUP = 'https://meetup.connpass.com/event/12/'
const ALONE = 'https://alone.connpass.com/event/13/'
const LUMA = 'https://luma.com/demo-night'
const LONG =
  'とても長い集まりの名前がついている勉強会の第十二回、KubernetesCommunityDaysTokyoAndOsaka2026'

let browser: Browser
let manager = ''
beforeAll(async () => {
  await applyMigrations(db)
  manager = await signIn(env)
  await orm
    .insert(accounts)
    .values({ user_id: BOB, handle: 'bob', created_at: 10 })
  await orm
    .insert(profiles)
    .values({ user_id: BOB, name: 'Wolfeschlegelsteinhausenbergerdorff' })
  await seedCommunity(db, {
    id: 1,
    handle: 'meetup',
    name: 'しもきた LT ナイト',
    links: ['https://meetup.connpass.com/'],
  })
  for (let n = 1; n <= 6; n += 1)
    await seedPublic(db, `talk-${n}`, 100 - n, `発表 ${n}`, BOB)
  for (const [n, [url, title]] of [
    [MEETUP, 'しもきた LT ナイト #12'],
    [MEETUP, ''],
    [MEETUP, ''],
    [ALONE, LONG],
    [LUMA, 'Demo Night'],
  ].entries())
    await seedTalkLink(db, {
      deckId: `talk-${n + 1}`,
      owner: BOB,
      url: url!,
      title,
    })
  // One of here that the community put in, and three kept elsewhere.
  for (const [n, presenter] of [
    'とてもながいなまえのひと',
    'mio',
    '',
  ].entries())
    await external(`https://slides.example/${n}`, `外の発表 ${n}`, presenter)
  await external('https://slides.example/6', '発表 6', '', 'talk-6')
  browser = await openTestBrowser()
}, 60_000)
afterAll(async () => {
  await browser?.close()
  await platform.dispose()
}, 60_000)

async function external(
  url: string,
  title: string,
  presenter: string,
  linkedDeckId?: string,
) {
  const added = await addExternalTalk(db, {
    meetingUrl: MEETUP,
    url,
    title,
    presenter,
    communityId: 1,
    linkedDeckId,
    addedBy: OWNER_ID,
    playerUrl: null,
    now: 200,
  })
  expect(added.kind).toBe('added')
}

/** What stands where, read at once so that nothing moves in between. */
const measured = (page: Page) =>
  page.evaluate(() => {
    // Firefox tells the same place with a difference far behind the point.
    const round = (at: number) => Math.round(at * 100) / 100
    const box = (element: Element | null) => {
      if (!element) return null
      const { left, right, top, bottom } = element.getBoundingClientRect()
      return {
        left: round(left),
        right: round(right),
        top: round(top),
        bottom: round(bottom),
      }
    }
    const name = document.querySelector('h1 > span')!
    const letters = document.createRange()
    letters.selectNodeContents(name.querySelector('span')!)
    const lines = [...letters.getClientRects()]
    return {
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      page: box(document.querySelector('.gathering'))!,
      name: {
        size: Number.parseFloat(getComputedStyle(name).fontSize),
        lines: new Set(lines.map(({ top }) => Math.round(top))).size,
        left: Math.min(...lines.map(({ left }) => left)),
        right: Math.max(...lines.map(({ right }) => right)),
        top: box(name)!.top,
      },
      whose: box(document.querySelector('.gathering-line > p')),
      logo: box(document.querySelector('.gathering-line .community-logo')),
      ways: [...document.querySelectorAll('.gathering-ways > a')].map((way) =>
        box(way)!,
      ),
      cards: [...document.querySelectorAll('.slide-list > li')].map((card) => ({
        cover: box(card.querySelector('.deck-cover'))!,
        face: box(card.querySelector('.cover-author')),
        by: box(card.querySelector('.slide-by')),
        menu: box(card.querySelector('summary')),
      })),
    }
  })
type Seen = Awaited<ReturnType<typeof measured>>

/**
 * What stands over the name: the two ends of one line, or on a narrow screen one
 * end under the other. The ways on are at the right end also when nothing is said
 * at the left.
 */
function checkLine(
  { page, whose, ways, name }: Seen,
  one: boolean,
  at: string,
) {
  const first = ways[0]!
  const last = ways.at(-1)!
  expect(name.top, at).toBeGreaterThanOrEqual(last.bottom)
  if (one || !whose) expect(last.right, at).toBeCloseTo(page.right, 0)
  else expect(first.left, at).toBe(page.left)
  if (!whose) return
  expect(whose.left, at).toBe(page.left)
  if (one) {
    expect(first.left, at).toBeGreaterThan(whose.right)
    expect((first.top + first.bottom) / 2, at).toBeCloseTo(
      (whose.top + whose.bottom) / 2,
      0,
    )
  } else expect(first.top, at).toBeGreaterThanOrEqual(whose.bottom)
}

/** The name, as wide as the page unless that makes it too small or too large. */
function checkName({ page, name, cards }: Seen, height: number, at: string) {
  const room = page.right - page.left
  const least = room < 620 ? 26 : 34
  const most = Math.min(height / 4, 260)
  // Firefox makes the letters wider than the service counted, by a 500th.
  const slack = 1 + room / 500
  expect(name.left, at).toBeGreaterThanOrEqual(page.left - slack)
  expect(name.right, at).toBeLessThanOrEqual(page.right + slack)
  expect(name.size, at).toBeGreaterThanOrEqual(least)
  if (name.size > least) expect(name.lines, at).toBe(1)
  if (name.size > least && name.size < most - 1)
    expect(name.right, at).toBeGreaterThan(page.left + 0.95 * room)
  // The cover stands in from the face, which begins where the name does.
  expect(cards[0]!.face!.left, at).toBeCloseTo(page.left, 0)
}

function checkCards({ cards }: Seen, columns: number, at: string) {
  const { top } = cards[0]!.cover
  expect(
    cards.filter(({ cover }) => Math.abs(cover.top - top) < 0.5).length,
    at,
  ).toBe(Math.min(columns, cards.length))
  for (const { cover, face, by, menu } of cards) {
    expect(face === null, at).toBe(by === null)
    if (by && face) {
      expect(by.bottom, at).toBeLessThanOrEqual(cover.top)
      expect(by.left, at).toBeGreaterThan(face.right)
      expect(by.right, at).toBeLessThanOrEqual((menu?.left ?? cover.right) + 1)
    }
    // It ends where the cover does, however little is said beside it.
    if (menu) {
      expect(menu.bottom, at).toBeLessThanOrEqual(cover.top)
      expect(Math.abs(menu.right - cover.right), at).toBeLessThan(12)
    }
  }
}

test('F45-AC52, F45-AC53, F45-AC55, F45-AC56, F45-AC57, F45-AC66: Given a gathering of a community, one of a group that has none and one of no group, When a manager opens them on screens from 320px to 1920px wide in either language, Then the name is as wide as the page under one line, who spoke and the actions stand over each cover, and nothing runs out or over another', async () => {
  for (const lang of ['ja-JP', 'en-US'])
    for (const [url, menus] of [
      [MEETUP, 4],
      [ALONE, 0],
      [LUMA, 0],
    ] as const) {
      const { page } = await openPage(browser, env, linkPagePath(url), {
        cookie: manager,
        lang,
        // No cover is there: each slide is its title, on white (F45-AC53).
        down: (_method, path) => path.startsWith('/covers/'),
      })
      await page.emulateMedia({ reducedMotion: 'reduce' })
      for (const [width, height, columns] of [
        [320, 700, 1],
        [390, 844, 1],
        [820, 1180, 2],
        [844, 390, 2],
        [900, 700, 3],
        [1280, 800, 4],
        [1920, 1000, 5],
      ] as const) {
        const at = `${url} in ${lang} at ${width}x${height}`
        await page.setViewportSize({ width, height })
        await facesLoaded(page)
        const seen = await measured(page)
        expect(seen.overflow, at).toBeLessThanOrEqual(0)
        expect(seen.cards.filter(({ menu }) => menu).length, at).toBe(menus)
        checkLine(seen, width > 760, at)
        expect(seen.logo ? seen.logo.right - seen.logo.left : null, at).toBe(
          url === MEETUP ? 32 : null,
        )
        checkName(seen, height, at)
        checkCards(seen, columns, at)
      }
      await expect
        .poll(
          () =>
            page
              .locator('.slide-list .deck-cover')
              .evaluateAll((covers) =>
                covers.map((cover) => [
                  getComputedStyle(cover).backgroundColor,
                  getComputedStyle(cover.querySelector('.deck-cover-name')!)
                    .visibility,
                ]),
              )
              .then((shown) => new Set(shown.map(String))),
          POLL,
        )
        .toEqual(new Set(['rgb(255, 255, 255),visible']))
      await page.context().close()
    }
}, 60_000)

test.each([1280, 390])(
  'F45-AC54, F45-AC66: Given the page of a gathering at %ipx, When a cover is touched and then the actions of a slide are opened, Then only the discs of that slide show, nothing moves, and the actions stand over the slides below',
  async (width) => {
    const { page } = await openPage(browser, env, linkPagePath(MEETUP), {
      cookie: manager,
      down: (_method, path) => path.startsWith('/covers/'),
    })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setViewportSize({ width, height: 900 })
    await facesLoaded(page)
    const before = await measured(page)
    await page.locator('.slide-list a.slide').nth(1).focus()
    const discs = () =>
      page
        .locator('.slide-list a.slide')
        .evaluateAll((slides) =>
          slides.map((slide) =>
            ['::before', '::after'].map(
              (disc) => getComputedStyle(slide, disc).scale,
            ),
          ),
        )
    await expect
      .poll(discs, POLL)
      .toEqual(before.cards.map((_, n) => (n === 1 ? ['1', '1'] : ['0', '0'])))
    expect((await measured(page)).cards).toEqual(before.cards)

    const card = page.locator('.slide-list > li', { hasText: '外の発表 0' })
    await card.getByLabel('そのほかの操作').press('Enter')
    const items = card.locator('.menu-items > a')
    expect(await items.allTextContents()).toEqual(['編集', '削除', '通報する'])
    expect(
      await items.evaluateAll((links) =>
        links.map((link) => {
          link.scrollIntoView({ block: 'nearest' })
          const { left, right, top, bottom } = link.getBoundingClientRect()
          const over = document.elementFromPoint(
            (left + right) / 2,
            (top + bottom) / 2,
          )
          return over === link && left >= 0 && right <= window.innerWidth
        }),
      ),
    ).toEqual([true, true, true])
    await page.context().close()
  },
)
