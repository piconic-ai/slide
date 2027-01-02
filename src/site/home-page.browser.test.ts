import { and, eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import type { Browser, Locator, Page } from 'playwright'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import {
  resetCommunities,
  seedCommunity,
  seedTalkLink,
} from '../communities/test-communities'
import { drawnCovers } from '../covers/test-drawn-covers'
import {
  accounts,
  communityFollows,
  decks,
  follows,
  profiles,
} from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { openPage } from '../drops/test-browser'
import {
  OWNER_ID,
  resetTables,
  seedPublic,
  signIn,
  testEnv,
} from '../publication/test-support'
import { openTestBrowser } from '../test-open-browser'
import { facesLoaded } from '../test-page-ready'
import { getPlatformProxy } from '../test-platform'
import { slideColours } from './design-tokens'
import { POSTER_SIZES, posterSize } from './poster-shape'
import { rgb } from './test-rgb'

// The page is public/index.html from `pnpm build`; CI builds before testing.
const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const orm = drizzle(db)
/** Set while no slide can be drawn, and so no cover is there. */
let noCovers = false
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
  BROWSER: await drawnCovers(platform.env.IMAGES, () => noCovers),
} as unknown as Env
const BOB = '2'
const CAROL = '3'
const POLL = { timeout: 10_000 }

let browser: Browser
let alice = ''
beforeAll(async () => {
  await applyMigrations(db)
  browser = await openTestBrowser()
}, 60_000)
beforeEach(async () => {
  await resetTables(db)
  await resetCommunities(db)
  alice = await signIn(env)
  await orm.insert(accounts).values([
    { user_id: BOB, handle: 'bob', created_at: 10 },
    { user_id: CAROL, handle: 'carol', created_at: 20 },
  ])
}, 60_000)
afterAll(async () => {
  await browser?.close()
  await platform.dispose()
}, 60_000)

let count = 0
/** One public slide, at a gathering or at none. */
async function talk(at: number, title: string, meeting?: string, owner = BOB) {
  const id = `t${++count}`
  await seedPublic(db, id, at, title, owner)
  if (meeting)
    await seedTalkLink(db, {
      deckId: id,
      owner,
      url: `https://meet.example/${encodeURIComponent(meeting)}`,
      title: meeting,
    })
}
/** A gathering of so many slides, each called by its number. */
async function gathering(name: string, slides: number, at: number) {
  for (let n = 1; n <= slides; n += 1)
    await talk(at + n, `${name} / ${n}`, name, n % 2 ? BOB : CAROL)
}

/** The scripts, but for the one that the page waits for (known-account.tsx). */
const isLate = (path: string) =>
  path.endsWith('.js') && !path.includes('/known-account-')
const posters = (page: Page) => page.locator('.poster')
const pressed = (mark: Locator) => mark.getAttribute('aria-pressed')
/** Presses a button by the keyboard, and waits until its request is answered. */
async function press(button: Locator) {
  await button.press('Enter')
  await expect.poll(() => button.getAttribute('aria-busy'), POLL).toBeNull()
}
/** What has the focus, by its name. */
const focused = (page: Page) =>
  page.evaluate(() => {
    const element = document.activeElement
    return element?.getAttribute('aria-label') ?? element?.textContent?.trim()
  })
const names = (cards: Locator) =>
  cards.evaluateAll((all) => all.map((card) => card.getAttribute('aria-label')))
const more = (page: Page, of: Locator = page.locator('main')) =>
  of.getByRole('button', { name: /もっと見る|もう一度読み込む/ })

/**
 * The columns of a poster on a screen of a width (DESIGN.md, "ポスター"), or how wide a
 * slide is in the row that a phone has instead, and what is between it and the next.
 */
const columnsOf = (slides: number, first: boolean, width: number) => {
  const { wide, middle, half } = POSTER_SIZES[posterSize(slides)]!
  if (width < 761) return { slide: width - 36 - 38, gap: 16 }
  return first ? (width < 1100 ? middle : wide) : half
}

/** What stands where, read at once so that nothing moves in between. */
const measured = (page: Page) =>
  page.evaluate(() => {
    const box = (element: Element) => element.getBoundingClientRect()
    /** The lines of a text, by the tops of the boxes it is drawn in. */
    const lines = (element: Element) => {
      const range = document.createRange()
      range.selectNodeContents(element)
      const rects = [...range.getClientRects()]
      return {
        count: new Set(rects.map(({ top }) => Math.round(top))).size,
        width:
          Math.max(...rects.map(({ right }) => right)) -
          Math.min(...rects.map(({ left }) => left)),
        left: Math.min(...rects.map(({ left }) => left)),
        bottom: Math.max(...rects.map(({ bottom }) => bottom)),
      }
    }
    /** How wide a slide is in a row that moves sideways, and what is between two. */
    const rowOf = (list: Element) => {
      if (getComputedStyle(list).display !== 'flex') return null
      const [slide, next] = [...list.children].map(box)
      return { slide: slide!.width, gap: next!.left - slide!.right }
    }
    return {
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      newSlides: rowOf(document.querySelector('.slide-list')!),
      posters: [...document.querySelectorAll('.poster')].map((poster) => {
        const name = poster.querySelector('h2 > a')!
        const list = poster.querySelector('ul')!
        const style = getComputedStyle(list)
        const [pad = 0, over = 0] = ['left', 'top'].map((side) =>
          Number.parseFloat(style.getPropertyValue(`padding-${side}`)),
        )
        return {
          size: Number.parseFloat(getComputedStyle(name).fontSize),
          name: lines(name.querySelector('span')!),
          link: box(name).width,
          columns: rowOf(list) ?? style.gridTemplateColumns.split(' ').length,
          // A row goes on to the edges of the screen.
          left: box(list).left + pad,
          top: box(list).top + over,
          covers: box(list.querySelector('.slide-face')!).top,
          width: box(list).width - 2 * pad,
        }
      }),
      slides: [...document.querySelectorAll('.slide-list > li')].filter(
        (item) => box(item).height > 0,
      ).length,
      // Those of the covers that are all on the screen, from one side to the other.
      faces: [...document.querySelectorAll('.cover-author')]
        .filter((face) => {
          const cover = box(face.parentElement!)
          return (
            box(face).height > 0 &&
            cover.left >= 0 &&
            cover.right <= window.innerWidth
          )
        })
        .map((face) => {
          const link = face.parentElement!
          const [at, cover] = [box(face), box(link.firstElementChild!)]
          const middle = at.left + at.width / 2
          const name =
            link.querySelector('.cover-name') ??
            link.previousElementSibling?.querySelector('.slide-by')
          return {
            size: at.width,
            /** How far its middle is from the corner of the cover. */
            off: [middle - cover.left, at.top + at.height / 2 - cover.top],
            /** How far it stands in from where the list begins; none for the first of a row. */
            in: at.left - box(link.closest('li')!).left,
            /** From the face to the name, and from the name to the cover. */
            name: name?.getClientRects().length
              ? [lines(name).left - at.right, cover.top - lines(name).bottom]
              : null,
            /** Where its two edges lead; null for what is not in sight. */
            opens: [at.top + 2, at.bottom - 2].map(
              (edge) =>
                document
                  .elementFromPoint(middle, edge)
                  ?.closest('a')
                  ?.getAttribute('href') ?? null,
            ),
            slide: link.getAttribute('href'),
            poster: link.closest('.poster') !== null,
          }
        }),
      cut: [
        ...document.querySelectorAll(
          '.slide-by, .newcomer-name, .words > li > a',
        ),
      ].flatMap((name) =>
        name.scrollWidth > name.clientWidth ? [name.textContent] : [],
      ),
    }
  })

type Seen = Awaited<ReturnType<typeof measured>>['posters']

/**
 * Looks at the faces: the middle of each is the corner of its cover, it begins where
 * the list does, and who it is stands beside it, but on the posters of a wide screen.
 */
function checkFaces(
  faces: Awaited<ReturnType<typeof measured>>['faces'],
  named: boolean,
  phone: boolean,
  at: string,
) {
  expect(faces.length, at).toBeGreaterThan(0)
  for (const { size, off, in: into, name, opens, slide } of faces) {
    if (phone) expect(size, at).toBe(52)
    expect(size, at).toBeGreaterThanOrEqual(20)
    expect(size, at).toBeLessThanOrEqual(52)
    for (const away of [...off, into])
      expect(Math.abs(away), at).toBeLessThan(0.6)
    expect(name !== null, at).toBe(named)
    if (name) {
      expect(name[0], at).toBeGreaterThanOrEqual(4)
      expect(name[1], at).toBeGreaterThanOrEqual(0)
    }
    for (const leads of opens) if (leads !== null) expect(leads, at).toBe(slide)
  }
  expect(
    faces.some(({ opens }) => opens.every((leads) => leads !== null)),
    at,
  ).toBe(true)
}

/** Looks at the posters on a screen, of so many slides each, the newest first. */
function checkPosters(
  all: Seen,
  slides: readonly number[],
  screen: number,
  at: string,
) {
  const wide = screen > 760
  expect(
    all.map(({ columns }) => columns),
    at,
  ).toEqual(slides.map((each, n) => columnsOf(each, n === 0, screen)))
  for (const { name, link, size, width } of all) {
    expect(link, at).toBeCloseTo(width, 0)
    expect(name.width, at).toBeLessThanOrEqual(width + 1)
    // The smallest is 34px, or 26px over a row of covers under 620px.
    if (size > (width < 620 ? 26 : 34)) expect(name.count, at).toBe(1)
  }
  const [first, second, third, last] = all as [
    Seen[number],
    Seen[number],
    Seen[number],
    Seen[number],
  ]
  // The first is as wide as the page, and so is every one on a narrow screen. Two
  // side by side have their covers at one height, however many stand in a row.
  expect(Math.abs(third.covers - second.covers) < 0.5, at).toBe(wide)
  expect(second.width / first.width < 0.5, at).toBe(wide)
  expect(last.left, at).toBe(first.left)
  // Its name ends where its covers end.
  expect(first.name.width / first.width, at).toBeGreaterThan(0.95)
}

test('F44-AC40, F44-AC41, F44-AC42, F44-AC51: Given gatherings of several sizes, one with a very long name, When the top page is shown from 320px to 1920px in both languages, Then posters, names and slides stand as DESIGN.md says, and nothing is cut or runs past the screen', async () => {
  const long =
    'とても長い集まりの名前がついている勉強会の第十二回、KubernetesCommunityDaysTokyoAndOsaka2026'
  await gathering('1111111111', 2, 100)
  await gathering(long, 3, 200)
  await gathering('しもきた LT ナイト #12', 9, 300)
  await gathering('高校生 LT まつり 2026', 16, 400)
  const sizes = [16, 9, 3, 2]
  for (let n = 0; n < 6; n += 1) await talk(10 + n, `Alone ${n}`)
  await orm.insert(profiles).values([
    { user_id: BOB, name: 'Wolfeschlegelsteinhausenbergerdorff' },
    { user_id: CAROL, name: 'とてもながいなまえのひとがいます' },
  ])
  await seedCommunity(db, {
    id: 1,
    handle: 'long',
    name: 'Donaudampfschifffahrtsgesellschaft',
    links: ['https://long.example/'],
    creator: BOB,
  })
  for (const lang of ['ja', 'en']) {
    const { page } = await openPage(browser, env, `/?lang=${lang}`)
    // The colours of a cover show at once, and not over some frames.
    await page.emulateMedia({ reducedMotion: 'reduce' })
    for (const [width, slides] of [
      [320, 4],
      [390, 4],
      [768, 3],
      [1280, 4],
      [1920, 5],
    ] as const) {
      const at = `${lang} at ${width}px`
      await page.setViewportSize({ width, height: width < 500 ? 844 : 760 })
      await facesLoaded(page)
      const seen = await measured(page)
      expect(seen.overflow, at).toBeLessThanOrEqual(0)
      // Nor when the last cover of a row shows its colours.
      await page
        .locator('.slide-list a.slide:visible')
        .nth(slides - 1)
        .hover()
      expect((await measured(page)).overflow, at).toBeLessThanOrEqual(0)
      expect(seen.cut, at).toEqual([])
      expect(seen.slides, at).toBe(slides)
      checkPosters(seen.posters, sizes, width, at)
      // The new slides stand as those of a poster do on a phone.
      expect(seen.newSlides, at).toEqual(
        width < 761 ? columnsOf(2, false, width) : null,
      )
      // On the posters, and beside the names that stand over the other covers.
      for (const place of ['.poster-slides', '.slide-list']) {
        await page
          .locator(place)
          .first()
          .evaluate((list) => list.scrollIntoView({ block: 'center' }))
        const phone = width < 761
        const { faces } = await measured(page)
        const isPoster = place === '.poster-slides'
        checkFaces(
          faces.filter(({ poster }) => poster === isPoster),
          phone || !isPoster,
          phone,
          `${at}, ${place}`,
        )
      }
      await page.evaluate(() => scrollTo(0, 0))
    }
    await page.context().close()
  }
}, 60_000)

test.each([
  [1350, 940],
  [375, 2400],
])(
  'F44-AC48, F03-AC81, F03-AC223: Given scripts that come after the page is drawn, and the faces last, When the top page opens at %ipx, Then nothing moves for the scripts, and the faces move it by at most 0.1',
  async (width, height) => {
    for (let n = 1; n <= 6; n += 1) await gathering(`会 ${n}`, 2 + n, n * 100)
    for (let n = 0; n < 6; n += 1) await talk(10 + n, `Alone ${n}`)
    await seedCommunity(db, {
      id: 1,
      handle: 'meetup',
      links: ['https://meetup.example/'],
      creator: BOB,
    })
    const context = await browser.newContext({
      locale: 'ja-JP',
      viewport: { width, height },
    })
    await context.addInitScript(() => {
      const moved = { sum: 0, what: [] as string[], painted: false }
      Object.assign(window, { moved })
      type Shift = PerformanceEntry & {
        value: number
        sources: {
          node: Node | null
          previousRect: DOMRect
          currentRect: DOMRect
        }[]
      }
      const at = ({ x, y, width, height }: DOMRect) =>
        [x, y, width, height].map(Math.round).join(' ')
      new PerformanceObserver((list) => {
        for (const { value, sources } of list.getEntries() as Shift[]) {
          moved.sum += value
          // Named for whoever reads that it failed.
          for (const { node, previousRect, currentRect } of sources)
            moved.what.push(
              `${node?.nodeName} "${node?.textContent?.slice(0, 40)}" from ${at(previousRect)} to ${at(currentRect)}`,
            )
        }
      }).observe({ type: 'layout-shift', buffered: true })
      new PerformanceObserver(() => (moved.painted = true)).observe({
        type: 'paint',
        buffered: true,
      })
    })
    const scripts = Promise.withResolvers<void>()
    const faces = Promise.withResolvers<void>()
    const { page } = await openPage(browser, env, '/', {
      context,
      cookie: alice,
      waitUntil: 'commit',
      hold: (_method, path) =>
        path.startsWith('/fonts/')
          ? faces.promise
          : isLate(path)
            ? scripts.promise
            : undefined,
    })
    const moved = () =>
      page.evaluate(
        () =>
          (
            window as unknown as {
              moved: { sum: number; what: string[]; painted: boolean }
            }
          ).moved,
      )
    await expect.poll(async () => (await moved()).painted, POLL).toBe(true)
    scripts.resolve()
    // Someone can be followed once the scripts are there, and not before.
    const mark = page.getByRole('button', { name: /^@bob / })
    await expect
      .poll(async () => {
        if ((await pressed(mark)) === 'false') await mark.click()
        return pressed(mark)
      }, POLL)
      .toBe('true')
    expect(await moved()).toMatchObject({ sum: 0, what: [] })

    faces.resolve()
    await page.waitForLoadState('load')
    await page.evaluate(async () => {
      await document.fonts.ready
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      )
    })
    expect((await moved()).sum).toBeLessThanOrEqual(0.1)
    await context.close()
  },
)

test('F44-AC13, F44-AC14, F44-AC25, F44-AC39, F44-AC43, F53-AC11: Given six gatherings and more slides than are shown, When the reader comes to the end and then asks for more, once in vain, Then the rest come only when asked for, after the others, a slide of a poster is not added to the list, and all of it is there again when the page is read again', async () => {
  for (let n = 1; n <= 4; n += 1) await gathering(`会 ${n}`, 2, n * 1000)
  // The two oldest gatherings, each with a slide of its own time and a new one.
  for (const [n, name] of ['fifth', 'sixth'].entries()) {
    await talk(60 + n, `${name} / old`, name)
    await talk(9000 + n, `${name} / new`, name, CAROL)
  }
  for (let n = 1; n <= 8; n += 1) await talk(100 + n, `Alone ${n}`)
  let down = true
  let held: Promise<void> | undefined
  const { page } = await openPage(browser, env, '/', {
    down: (_method, path) => down && path.startsWith('/api/'),
    hold: (_method, path) => (path === '/' ? held : undefined),
  })
  const list = page.locator('.home-slides')
  const cards = list.locator('a.slide')
  const first = ['sixth / new', 'Alone 8', 'Alone 7', 'Alone 6', 'Alone 5']

  // The end of the page brings nothing by itself.
  await page.locator('.site-footer').scrollIntoViewIfNeeded()
  expect(await posters(page).count()).toBe(5)
  expect(await names(cards)).toEqual(first)

  const ofPosters = more(page).first()
  await press(ofPosters)
  await page.getByText('続きを読み込めませんでした。').first().waitFor(POLL)
  expect(await posters(page).count()).toBe(5)
  expect(await focused(page)).toBe('もう一度読み込む')
  down = false
  await ofPosters.press('Enter')
  await expect.poll(() => posters(page).count(), POLL).toBe(6)
  // It was the last: the button is gone, and the focus is on what it brought.
  expect(await focused(page)).toBe('sixth')
  expect(await more(page).count()).toBe(1)
  // Its new slide stays in the list, where it stood before.
  expect(await names(cards)).toEqual(first)

  down = true
  await press(more(page, list))
  await list.getByText('続きを読み込めませんでした。').waitFor(POLL)
  expect(await names(cards)).toEqual(first)
  expect(await cards.last().isVisible()).toBe(true)
  expect(await focused(page)).toBe('もう一度読み込む')
  down = false
  await more(page, list).press('Enter')
  await expect
    .poll(() => names(cards), POLL)
    .toEqual([...first, 'Alone 4', 'Alone 3', 'Alone 2', 'Alone 1'])
  expect(await more(page).count()).toBe(0)
  expect(await focused(page)).toBe('Alone 4')

  // The browser keeps no page here, so each of these reads it again.
  const all = [await names(cards), 6]
  const shown = async () => [await names(cards), await posters(page).count()]
  await page.reload()
  expect(await shown()).toEqual(all)
  const last = page.locator('.home-slides a.slide').last()
  await last.scrollIntoViewIfNeeded()
  const place = () => page.evaluate(() => window.scrollY)
  const left = await place()
  await last.click()
  await page.locator('main .slide-page').waitFor()
  await page.goBack()
  await posters(page).first().waitFor()
  expect(await shown()).toEqual(all)
  await expect.poll(place, POLL).toBe(left)
  // By the router, which reads the page of a gathering in place of this one.
  const name = page.locator('.poster-name a').last()
  await name.scrollIntoViewIfNeeded()
  const drawn = await page.evaluateHandle(() => {
    const places: string[] = []
    const look = () => {
      const page = document.querySelector('.gathering') ? 'gathering' : 'top'
      const now = `${page} ${Math.round(window.scrollY)}`
      if (places.at(-1) !== now) places.push(now)
      requestAnimationFrame(look)
    }
    look()
    return places
  })
  const [here = ''] = await drawn.jsonValue()
  expect(here).not.toBe('top 0')
  await name.click()
  await expect.poll(() => drawn.jsonValue(), POLL).toHaveLength(2)
  const settled = () =>
    page.waitForFunction(
      () => !document.documentElement.hasAttribute('data-bf-navigating'),
    )
  await settled()
  /** Goes back while the top page is slow to come. */
  const goBack = async () => {
    const { promise, resolve: letGo } = Promise.withResolvers<void>()
    held = promise
    await page.goBack()
    await page.evaluate(async () => {
      for (let frame = 0; frame < 3; frame += 1)
        await new Promise(requestAnimationFrame)
    })
    letGo()
  }
  await goBack()
  await expect.poll(() => drawn.jsonValue(), POLL).toHaveLength(3)
  await settled()
  // In place at once, with nothing scrolled before the other page is there.
  expect(await drawn.jsonValue()).toEqual([here, 'gathering 0', here])
  expect(await shown()).toEqual(all)

  // The same from another place, once the reader has gone on again.
  await page.evaluate(() => window.scrollBy(0, -300))
  await expect.poll(() => drawn.jsonValue(), POLL).toHaveLength(4)
  const there = (await drawn.jsonValue()).at(-1)!
  await page.goForward()
  await expect.poll(() => drawn.jsonValue(), POLL).toHaveLength(5)
  await settled()
  await goBack()
  await expect.poll(() => drawn.jsonValue(), POLL).toHaveLength(6)
  await settled()
  expect((await drawn.jsonValue()).slice(3)).toEqual([
    there,
    'gathering 0',
    there,
  ])

  // The gathering is read anew, and runs under a policy that is not enough for
  // the top page, which is then loaded whole.
  await page.goForward()
  await page.locator('.gathering').waitFor()
  await settled()
  await page.reload()
  await page.goBack()
  await posters(page).first().waitFor()
  // The faces come after it, and may move the page by some lines.
  await expect
    .poll(async () => Math.abs((await place()) - Number(there.slice(4))), POLL)
    .toBeLessThan(60)
  await page.context().close()
}, 60_000)

test('F53-AC12, F53-AC15: Given a signed-in reader, When they have the top page show more, move on to a gathering and then to their settings, Then the browser may keep the lists, and of the settings nothing is left to be seen, but they are read anew', async () => {
  for (let n = 1; n <= 6; n += 1) await gathering(`会 ${n}`, 2, n * 1000)
  for (let n = 1; n <= 8; n += 1) await talk(100 + n, `Alone ${n}`)
  const heard: string[] = []
  const context = await browser.newContext({ locale: 'ja-JP' })
  context.on('response', (response) => {
    const kind = response.request().resourceType()
    const kept = response.headers()['cache-control']
    heard.push(`${kind} ${new URL(response.url()).pathname}: ${kept}`)
  })
  const { page } = await openPage(browser, env, '/', { context, cookie: alice })
  await more(page).first().press('Enter')
  await expect.poll(() => posters(page).count(), POLL).toBe(6)
  await more(page, page.locator('.home-slides')).press('Enter')
  await expect.poll(() => heard.join(), POLL).toContain('/api/public/slides')
  await posters(page).first().locator('h2 a').click()
  await page.getByRole('heading', { level: 1, name: '会 6' }).waitFor(POLL)

  const told = (kind: string) => heard.filter((line) => line.startsWith(kind))
  expect(told('document')).toEqual([
    'document /: private, no-cache, no-transform',
  ])
  for (const asked of ['/api/session', '/api/home/posters', '/link/'])
    expect(told('fetch').join()).toContain(asked)
  expect(told('fetch').filter((line) => line.includes('no-store'))).toEqual([])

  await page.locator('.site-header .account summary.avatar').click()
  await page.locator('.site-header a[href="/settings"]').click()
  await page.getByRole('heading', { level: 1, name: '設定' }).waitFor(POLL)
  expect(told('fetch').at(-1)).toMatch(/^fetch \/settings: .*no-store/)

  // No page is kept in a browser that a test drives, so it is only told so.
  const heading = page.getByRole('heading', { level: 1, name: '設定' })
  const tell = (name: string) =>
    page.evaluate((name) => {
      dispatchEvent(new PageTransitionEvent(name, { persisted: true }))
    }, name)
  await tell('pagehide')
  expect(await heading.isVisible()).toBe(false)
  await tell('pageshow')
  await expect
    .poll(() => told('document').at(-1), POLL)
    .toMatch(/^document \/settings: .*no-store/)
  await heading.waitFor(POLL)
  await context.close()
}, 60_000)

test('F53-AC5, F53-AC6: Given a gathering on the top page, When the reader goes to its page and back, Then its name goes from where it stood to its place on the other page, and is there at once where motion is reduced', async () => {
  for (let n = 1; n <= 3; n += 1) await gathering(`会 ${n}`, 2, n * 1000)
  const { page } = await openPage(browser, env, '/')
  // The letters of a name, and where each motion of one begins, read while it is
  // held there.
  const begun = await page.evaluateHandle(() => {
    const letters = (name: Element) => {
      const range = document.createRange()
      range.selectNodeContents(name.querySelector(':scope > * > span')!)
      const { left, top, width, height } = range.getBoundingClientRect()
      return [left, top, width, height]
    }
    const begun: { at: number[]; past: number }[] = []
    const { animate } = Element.prototype
    Element.prototype.animate = function (...how) {
      const moving = animate.apply(this, how)
      if (!this.matches('.poster-name')) return moving
      moving.pause()
      const start = { at: letters(this), past: -1 }
      begun.push(start)
      // How far the page reaches is known once it is drawn.
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          const { scrollWidth, clientWidth } = document.documentElement
          start.past = scrollWidth - clientWidth
          moving.play()
        }),
      )
      return moving
    }
    Object.assign(window, { letters })
    return begun
  })
  // On the right, where the box of so short a name would reach past the window.
  const onPoster = page.locator('.poster > .poster-name').nth(2)
  const onItsPage = page.locator('.gathering > .poster-name')
  const atRest = async (name: Locator) => {
    await name.waitFor()
    await page.waitForFunction(
      () =>
        !document.documentElement.hasAttribute('data-bf-navigating') &&
        [...document.querySelectorAll('.poster-name')].every(
          (one) => one.getAnimations().length === 0,
        ),
    )
    return name.evaluate((element) => {
      const { letters } = window as unknown as {
        letters: (name: Element) => number[]
      }
      return { at: letters(element), over: getComputedStyle(element).zIndex }
    })
  }
  await onPoster.scrollIntoViewIfNeeded()
  const first = await atRest(onPoster)
  await onPoster.locator('a').click()
  const second = await atRest(onItsPage)
  await page.goBack()
  // Back at its place, and nothing of the motion is left.
  expect(await atRest(onPoster)).toEqual(first)
  // Over the discs of its slides, as its style has it, and no more than that.
  expect(first.over).toBe('2')
  expect(second.over).toBe('2')
  // Its letters set out as large as they were, from where they were.
  const starts = await begun.jsonValue()
  expect(starts).toHaveLength(2)
  for (const [n, { at }] of [first, second].entries()) {
    for (const [side, was] of at.entries())
      expect(Math.abs(starts[n]!.at[side]! - was!)).toBeLessThan(1.5)
    expect(starts[n]!.past).toBe(0)
  }
  expect(second.at[2]).toBeGreaterThan(first.at[2]!)

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await onPoster.locator('a').click()
  expect(await atRest(onItsPage)).toEqual(second)
  await page.goBack()
  expect(await atRest(onPoster)).toEqual(first)
  expect(await begun.jsonValue()).toHaveLength(2)
  await page.context().close()
})

test('F44-AC13: Given every slide of the page on the screen, When the reader asks for more and the last one is gone meanwhile, Then the way to more goes away and the focus stays in the list', async () => {
  for (let n = 1; n <= 6; n += 1) await talk(100 + n, `Alone ${n}`)
  const context = await browser.newContext({
    locale: 'ja-JP',
    viewport: { width: 1920, height: 1000 },
  })
  const { page } = await openPage(browser, env, '/', { context })
  await orm
    .update(decks)
    .set({ public_deployment_id: null })
    .where(eq(decks.id, `t${count - 5}`))

  await more(page).press('Enter')
  await expect.poll(() => more(page).count(), POLL).toBe(0)
  expect(await names(page.locator('.home-slides a.slide'))).toEqual(
    [6, 5, 4, 3, 2].map((n) => `Alone ${n}`),
  )
  await expect.poll(() => focused(page), POLL).toBe('Alone 2')
  await context.close()
})

test('F44-AC59, F52-AC17: Given a poster, When a cover is pointed at or reached by the keyboard, Then two discs in the colour of that slide alone look out from its corners, and nothing changes its size or place', async () => {
  await gathering('会', 4, 100)
  // From the start: a page that is there already hears of it a moment after the browser.
  const context = await browser.newContext({
    locale: 'ja-JP',
    reducedMotion: 'reduce',
  })
  const { page } = await openPage(browser, env, '/', { context })
  const slides = page.locator('.poster .slide')
  const look = () =>
    slides.evaluateAll((all) =>
      all.map((slide) => {
        const { left, top, width, height } = slide.getBoundingClientRect()
        const discs = ['::before', '::after'].map((disc) =>
          getComputedStyle(slide, disc),
        )
        return {
          box: [left, top, width, height],
          shown: discs.map(({ scale, backgroundColor }) =>
            scale === '0' ? null : backgroundColor,
          ),
          radii: discs.map((disc) => Number.parseFloat(disc.width) / 2 / width),
        }
      }),
    )
  const still = await look()
  expect(still.every(({ shown }) => shown.every((disc) => disc === null))).toBe(
    true,
  )
  for (const radius of still.flatMap(({ radii }) => radii))
    expect(radius).toBeCloseTo(0.16, 2)

  await slides.nth(1).hover()
  const pointed = await look()
  expect(pointed.map(({ box }) => box)).toEqual(still.map(({ box }) => box))
  expect(pointed.map(({ shown }) => shown.every(Boolean))).toEqual([
    false,
    true,
    false,
    false,
  ])
  const own = await slides.evaluateAll((all) =>
    all.map((slide) => (slide as HTMLElement).dataset.colours),
  )
  const colours = new Map<string | undefined, string>(
    Object.entries(slideColours),
  )
  const discsOf = (n: number) => Array(2).fill(rgb(colours.get(own[n])!))
  expect(pointed[1]!.shown).toEqual(discsOf(1))
  // They reach over the corners of its neighbours, which are pressed all the same.
  for (const [n, x, y] of [
    [0, -3, 3],
    [2, 3, -3],
  ] as const) {
    const [left, top, width, height] = still[n]!.box as [
      number,
      number,
      number,
      number,
    ]
    const at = [
      x < 0 ? left + width + x : left + x,
      y < 0 ? top + height + y : top + y,
    ]
    expect(
      await slides
        .nth(n)
        .evaluate(
          (slide, [x, y]) => slide.contains(document.elementFromPoint(x!, y!)),
          at,
        ),
    ).toBe(true)
  }

  await page.mouse.move(0, 0)
  await page.locator('.poster-name > a').focus()
  await page.keyboard.press('Tab')
  const reached = await look()
  expect(reached.map(({ box }) => box)).toEqual(still.map(({ box }) => box))
  expect(reached.map(({ shown }) => shown.every(Boolean))).toEqual([
    true,
    false,
    false,
    false,
  ])
  expect(reached[0]!.shown).toEqual(discsOf(0))
  await page.context().close()
})

test('F52-AC18, F44-AC60: Given a screen that is touched, When the top page is read and a row of it is moved sideways, Then one slide after the other, and it alone, shows its two discs, or the one that has the focus, and none before its cover is there', async () => {
  await gathering('会', 4, 100)
  // The last of them stays hidden until the reader asks for more.
  for (let n = 1; n <= 5; n += 1) await talk(90 - n, `Alone ${n}`)
  const context = await browser.newContext({
    locale: 'ja-JP',
    viewport: { width: 390, height: 500 },
    hasTouch: true,
    isMobile: true,
    reducedMotion: 'reduce',
  })
  const late = Promise.withResolvers<void>()
  const { page } = await openPage(browser, env, '/', {
    context,
    waitUntil: 'commit',
    hold: (_method, path) =>
      path.startsWith('/covers/') ? late.promise : undefined,
  })
  await page.locator(':root[data-covers] [data-looked]').waitFor()
  const slides = page.locator('.slide:visible')
  const order = await names(slides)
  expect(order).toHaveLength(8)
  /** The slides that show their discs, by their names. */
  const shown = () =>
    slides.evaluateAll((all) =>
      all.flatMap((slide) =>
        ['::before', '::after'].every(
          (disc) => getComputedStyle(slide, disc).scale === '1',
        )
          ? [slide.getAttribute('aria-label')]
          : [],
      ),
    )
  await page.locator('.poster-name > a').focus()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  expect(await focused(page)).toBe(order[1])
  expect(await shown()).toEqual([])
  late.resolve()
  await expect.poll(shown, POLL).toEqual([order[1]])
  await page.evaluate(() => {
    ;(document.activeElement as HTMLElement).blur()
    // The focus had moved the row.
    document.querySelector('.slide-row')!.scrollTo(0, 0)
  })
  await expect.poll(shown, POLL).toEqual([order[0]])

  // Every cover is there, and nothing waits for one any more.
  for (const slide of await slides.all()) await slide.scrollIntoViewIfNeeded()
  await expect
    .poll(
      () => slides.locator('> [data-hold-name]:not([data-loaded])').count(),
      POLL,
    )
    .toBe(0)
  const rows = page.locator('.slide-row')
  for (const row of await rows.all())
    await row.evaluate((list) => list.scrollTo(0, 0))
  /** The slides that show their discs one after the other, while something is moved. */
  const turnsOf = (what: Locator, way: 'down' | 'sideways') =>
    what.evaluate(async (moved, way) => {
      const frame = () => new Promise((done) => requestAnimationFrame(done))
      const covers = [...document.querySelectorAll('.slide')]
      const turns: string[] = []
      const end =
        way === 'down'
          ? moved.scrollHeight - moved.clientHeight
          : moved.scrollWidth - moved.clientWidth
      // The row would go back to the nearest slide at each step.
      if (way === 'sideways')
        (moved as HTMLElement).style.scrollSnapType = 'none'
      for (let at = 0; at <= end; at += 5) {
        moved.scrollTo(way === 'down' ? { top: at } : { left: at })
        await frame()
        await frame()
        const lit = covers.filter((cover) =>
          ['::before', '::after'].every(
            (disc) => getComputedStyle(cover, disc).scale === '1',
          ),
        )
        const now = lit.map((cover) => cover.getAttribute('aria-label')).join()
        if (now !== turns.at(-1)) turns.push(now)
      }
      return turns
    }, way)
  // Down the page it is the first of each row. The page goes on below its slides, where
  // none is looked at.
  const html = page.locator('html')
  expect(await turnsOf(html, 'down')).toEqual([order[0], order[4], ''])
  await html.evaluate((all) => all.scrollTo(0, 0))
  expect(await turnsOf(rows.first(), 'sideways')).toEqual(order.slice(0, 4))

  // What the reader asks for stands at the end of the row, which moves on to it.
  await more(page).click()
  const added = page.getByRole('link', { name: 'Alone 5' })
  const isSeen = () =>
    added.evaluate((slide) => {
      const { left, right } = slide.getBoundingClientRect()
      return right > left && left >= 0 && right <= innerWidth
    })
  await expect.poll(isSeen, POLL).toBe(true)
  await context.close()
})

test('F44-AC49, F44-AC60, F53-AC22: Given a phone and a gathering of five, When a finger moves its slides sideways, Then they stop at the next one, whose neighbour is asked for only now, the page stays, and the row stands there again once the reader comes back from a slide, where the row under the slide does the same, and from another page', async () => {
  await gathering('会', 5, 100)
  await gathering('前の会', 3, 50)
  const context = await browser.newContext({
    locale: 'ja-JP',
    viewport: { width: 390, height: 700 },
    hasTouch: true,
    isMobile: true,
  })
  const asked = new Set<string>()
  const { page } = await openPage(browser, env, '/', {
    context,
    hold: (_method, path) => {
      if (path.startsWith('/covers/')) asked.add(path)
      return undefined
    },
  })
  const row = page.locator('.slide-row').first()
  /** The covers of a row, as far as one of its slides. */
  const covers = (gathering: number, slides: number) =>
    page
      .locator('.slide-row')
      .nth(gathering)
      .locator('.slide-face > img')
      .evaluateAll(
        (images, slides) =>
          images
            .slice(0, slides)
            .map((image) => new URL((image as HTMLImageElement).src).pathname),
        slides,
      )
  /** Those that were asked for, in the smaller size that an image names first. */
  const read = () =>
    [...asked].map((path) => path.replace('/small/960/', '/small/480/')).sort()
  // The one that is seen and the edge of the next, of each gathering.
  await page.locator('[data-looked]').waitFor()
  const first = [...(await covers(0, 2)), ...(await covers(1, 2))]
  await expect.poll(read, POLL).toEqual([...first].sort())
  const place = () => row.evaluate(({ scrollLeft }) => Math.round(scrollLeft))
  const at = (await row.locator('.slide').first().boundingBox())!
  const finger = await context.newCDPSession(page)
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', moved = 0) =>
    finger.send('Input.dispatchTouchEvent', {
      type,
      touchPoints:
        type === 'touchEnd'
          ? []
          : [{ x: at.x + at.width * 0.9 - moved, y: at.y + at.height / 2 }],
    })
  await touch('touchStart')
  // It comes to rest before it lets go, a frame after the other: nothing is flung.
  for (const moved of [40, 80, 120, 160, 200, 240, 240, 240, 240, 240]) {
    await touch('touchMove', moved)
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(resolve)),
    )
  }
  await touch('touchEnd')
  // One slide further: as wide as the screen but for 74px, and 16px to the next.
  const one = 390 - 74 + 16
  await expect.poll(place, POLL).toBe(one)
  await expect
    .poll(read, POLL)
    .toEqual([...new Set([...first, ...(await covers(0, 3))])].sort())
  expect(await page.evaluate(() => [scrollX, scrollY])).toEqual([0, 0])
  // The row is over the name under it, which is pressed through it.
  const name = page.locator('.poster-name > a').nth(1)
  await name.click({ trial: true, position: { x: 200, y: 4 } })

  // The browser keeps no page here: it reads this one again.
  await row.locator('.slide').nth(1).click()
  await page.locator('main .slide-page').waitFor()
  // Under a slide the lists come once the reader is near them, as they do once more
  // when the reader comes back.
  const under = page.locator('[data-reader-lists="same-event"] .slide-row')
  const goDown = async () => {
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight))
    await under.waitFor()
  }
  const placeUnder = () =>
    under.evaluate(({ scrollLeft }) => Math.round(scrollLeft))
  await goDown()
  await under.evaluate((list, left) => list.scrollTo({ left }), 2 * one)
  await expect.poll(placeUnder, POLL).toBe(2 * one)
  const opened = page.url()
  await under.locator('.slide').nth(2).click()
  await page.waitForURL((url) => url.href !== opened)
  await page.goBack()
  await page.waitForURL(opened)
  await goDown()
  await expect.poll(placeUnder, POLL).toBe(2 * one)
  await page.goBack()
  await expect.poll(place, POLL).toBe(one)
  // And so does the router, from the page of the gathering.
  await page.locator('.poster-name > a').first().click()
  await page.locator('.gathering').waitFor()
  await page.goBack()
  await page.locator('.poster').first().waitFor()
  await expect.poll(place, POLL).toBe(one)

  // The keyboard brings all of a slide of which only the edge was seen. Browsers do so
  // by themselves where the next one is as wide as the screen, and not here.
  await page.setViewportSize({ width: 700, height: 844 })
  const box = (slide: number) =>
    row
      .locator('.slide')
      .nth(slide)
      .evaluate((link) => {
        const { left, right } = link.getBoundingClientRect()
        return [left, right].map(Math.round)
      })
  await row.locator('.slide').first().focus()
  for (const slide of [1, 2, 3]) {
    await page.keyboard.press('Tab')
    await expect.poll(() => box(slide), POLL).toEqual([18 + 26, 18 + 420])
  }
  // The last one ends where the heading does, also while its disc reaches on.
  await page.keyboard.press('Tab')
  const last = [700 - 18 - 420 + 26, 700 - 18]
  await expect.poll(() => box(4), POLL).toEqual(last)
  await page.evaluate(() => (document.activeElement as HTMLElement).blur())
  await row.locator('.slide[data-looked]').last().waitFor()
  await expect.poll(() => box(4), POLL).toEqual(last)
  await context.close()
})

test('F44-AC21, F44-AC32, F44-AC46: Given a reader who follows nobody, When they press the marks of a person and a community, Then each follow is kept in place, a failure can be tried again, and a page put away meanwhile is read anew', async () => {
  await orm.insert(follows).values({
    follower_user_id: BOB,
    followee_user_id: OWNER_ID,
    created_at: 1,
  })
  await seedCommunity(db, {
    id: 1,
    handle: 'meetup',
    name: 'Meetup',
    links: ['https://meetup.example/'],
    creator: BOB,
  })
  let down = false
  let hold: Promise<void> | undefined
  const { page, errors } = await openPage(browser, env, '/', {
    cookie: alice,
    down: (method) => down && method === 'POST',
    hold: (method) => (method === 'POST' ? hold : undefined),
  })
  const bob = page.getByRole('button', { name: /^@bob / })
  const meetup = page.getByRole('button', { name: /^Meetup / })
  const followed = async () =>
    (
      await orm
        .select()
        .from(follows)
        .where(
          and(
            eq(follows.follower_user_id, OWNER_ID),
            eq(follows.followee_user_id, BOB),
          ),
        )
    ).length
  const name = '@bob をフォローバックする'
  expect(await bob.getAttribute('aria-label')).toBe(name)

  await press(bob)
  expect(await pressed(bob)).toBe('true')
  expect(await focused(page)).toBe(name)
  expect(await followed()).toBe(1)
  await press(meetup)
  expect(await pressed(meetup)).toBe('true')
  expect(
    await orm
      .select()
      .from(communityFollows)
      .where(eq(communityFollows.user_id, OWNER_ID)),
  ).toHaveLength(1)

  down = true
  await press(bob)
  expect(await pressed(bob)).toBe('true')
  expect(await followed()).toBe(1)

  down = false
  const answer = Promise.withResolvers<void>()
  hold = answer.promise
  await bob.press('Enter')
  // It turns at once, and takes no other press until the answer.
  expect(await pressed(bob)).toBe('false')
  await bob.press('Enter')
  expect(await pressed(bob)).toBe('false')
  const again = page.waitForRequest((request) => request.isNavigationRequest())
  for (const type of ['pagehide', 'pageshow'])
    await page.evaluate(
      (name) =>
        window.dispatchEvent(
          new PageTransitionEvent(name, { persisted: true }),
        ),
      type,
    )
  await again
  hold = undefined
  answer.resolve()
  await page.waitForLoadState('load')
  expect(await bob.getAttribute('aria-busy')).toBeNull()
  // What could not be loaded is told on the console as well.
  expect(errors.filter((error) => !error.startsWith('Failed to load'))).toEqual(
    [],
  )
  await page.context().close()
})

test('F44-AC22, F44-AC48: Given a visitor, When they press the mark of a person, Then they are asked to sign in and no follow is sent, and without JavaScript every name and cover of the page still leads on', async () => {
  for (let n = 1; n <= 6; n += 1) await gathering(`会 ${n}`, 2, n * 100)
  for (let n = 0; n < 6; n += 1) await talk(10 + n, `Alone ${n}`)
  const { page } = await openPage(browser, env, '/')
  const posts: string[] = []
  page.on('request', (request) => {
    if (request.method() === 'POST') posts.push(request.url())
  })
  await page.getByRole('link', { name: '@bob をフォローする' }).click()
  await page.getByRole('dialog').waitFor(POLL)
  expect(
    await page
      .getByRole('dialog')
      .getByRole('link', { name: 'ログインして続ける' })
      .getAttribute('href'),
  ).toBe('/login?to=top')
  expect(posts).toEqual([])
  await page.context().close()

  const context = await browser.newContext({ javaScriptEnabled: false })
  const still = await openPage(browser, env, '/', { context })
  const slides = still.page.locator('main a.slide')
  expect(await slides.count()).toBe(5 * 2 + 5)
  for (const slide of await slides.all())
    expect(await slide.isVisible()).toBe(true)
  expect(await still.page.locator('main button:visible').count()).toBe(0)
  for (const name of ['アップロード', 'ログイン'])
    expect(await still.page.getByRole('link', { name }).isVisible()).toBe(true)
  await slides.last().focus()
  await slides.last().press('Enter')
  await still.page.waitForURL('**/@bob/*')
  await still.page.goBack()
  await still.page.getByRole('link', { name: '会 5', exact: true }).click()
  await still.page.waitForURL('**/link/meet.example/*')
  await context.close()
}, 60_000)

test('F03-AC10, F44-AC52, F44-AC54: Given covers on a poster and in the list, When they can be drawn, Then a small one fills each, and when none can, the title stands there and the slide still opens', async () => {
  await gathering('会', 2, 100)
  await talk(10, 'Alone')
  const drawn = (page: Page) =>
    page
      .locator('a.slide > :first-child > img[data-cover]')
      .evaluateAll((all) =>
        (all as HTMLImageElement[]).map((image) => {
          const face = image.parentElement!.getBoundingClientRect()
          const box = image.getBoundingClientRect()
          return {
            width: Number(
              /\/covers\/small\/(\d+)\//.exec(image.currentSrc)?.[1],
            ),
            fills:
              image.naturalWidth > 1 &&
              Math.abs(box.width - face.width) < 1 &&
              Math.abs(box.height - face.height) < 1,
          }
        }),
      )
  // Two on a poster as wide as the page are larger than 240px, and every one on a phone.
  for (const [screen, dense, widths] of [
    [1280, 1, [960, 960, 480]],
    [390, 3, [960, 960, 960]],
  ] as const) {
    const context = await browser.newContext({
      locale: 'ja-JP',
      viewport: { width: screen, height: 844 },
      deviceScaleFactor: dense,
    })
    const { page } = await openPage(browser, env, '/', { context })
    await page.locator('.slide-list').scrollIntoViewIfNeeded()
    await expect
      .poll(() => drawn(page), POLL)
      .toEqual(widths.map((width) => ({ width, fills: true })))
    await context.close()
  }

  noCovers = true
  try {
    await resetTables(db)
    await signIn(env)
    await orm.insert(accounts).values([
      { user_id: BOB, handle: 'bob', created_at: 10 },
      { user_id: CAROL, handle: 'carol', created_at: 20 },
    ])
    await gathering('会', 2, 100)
    await talk(10, 'Alone')
    // They fail before the scripts are there to see it.
    const scripts = Promise.withResolvers<void>()
    const { page: bare } = await openPage(browser, env, '/', {
      waitUntil: 'commit',
      hold: (_method, path) => (isLate(path) ? scripts.promise : undefined),
    })
    const images = bare.locator('a.slide > :first-child > img[data-cover]')
    const states = () =>
      images.evaluateAll((all) =>
        (all as HTMLImageElement[]).map((image) =>
          image.hidden ? 'gone' : image.complete && !image.naturalWidth,
        ),
      )
    await expect.poll(states, POLL).toEqual([true, true, true])
    scripts.resolve()
    await expect.poll(states, POLL).toEqual(['gone', 'gone', 'gone'])
    await bare.waitForLoadState('load')
    expect(await states()).toEqual(['gone', 'gone', 'gone'])
    for (const title of ['会 / 2', '会 / 1', 'Alone'])
      expect(
        await bare.locator('main a.slide').getByText(title).isVisible(),
      ).toBe(true)
    // Black on white (DESIGN.md, "一覧").
    expect(
      await bare.locator('main a.slide').evaluateAll((all) =>
        all.map((slide) => {
          const title = slide.querySelector('.slide-title, .deck-cover-name')!
          return [
            getComputedStyle(title.parentElement!).backgroundColor,
            getComputedStyle(title).color,
          ]
        }),
      ),
    ).toEqual(Array(3).fill(['rgb(255, 255, 255)', 'rgb(0, 0, 0)']))
    await bare.getByRole('link', { name: 'Alone' }).click()
    await bare.waitForURL('**/@bob/*')
    await bare.context().close()
  } finally {
    noCovers = false
  }
}, 60_000)
