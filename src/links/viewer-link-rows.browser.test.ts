import { readFile } from 'node:fs/promises'
import type { Browser } from 'playwright'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { openTestBrowser } from '../test-open-browser'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { seedCommunity, seedTalkLink } from '../communities/test-communities'
import { applyMigrations } from '../db/test-migrations'
import {
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { readOn } from '../share/test-slides-first'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)

// Words with no place to break, as titles and names sometimes are.
const LONG_TITLE =
  'Supercalifragilisticexpialidocious_and_a_very_long_unbroken_talk_title_x'
const LONG_NAME = 'Community_name_without_any_break_0123456789'

let browser: Browser
beforeAll(async () => {
  await applyMigrations(platform.env.DB)
  await signIn(env)
  await seedPublic(platform.env.DB, 'talk', 100, 'Talk')
  await seedCommunity(platform.env.DB, {
    id: 77,
    handle: 'readers',
    name: LONG_NAME,
    links: ['https://group.connpass.com/'],
  })
  await seedTalkLink(platform.env.DB, {
    deckId: 'talk',
    kind: 'article',
    url: 'https://group.connpass.com/notes',
    title: LONG_TITLE,
  })
  await seedTalkLink(platform.env.DB, {
    deckId: 'talk',
    kind: 'other',
    url: 'https://alone.example/',
  })
  // Those another author carries too have pages of their own: a short one, and one
  // with no title.
  await signIn(env, 'other', { id: '2' })
  await seedPublic(platform.env.DB, 'reply', 200, 'Reply', '2')
  for (const [url, title] of [
    ['https://notes.example/a', 'A'],
    ['https://notes.example/b', ''],
  ] as const) {
    const link = { kind: 'other', url, title } as const
    await seedTalkLink(platform.env.DB, { deckId: 'talk', ...link })
    await seedTalkLink(platform.env.DB, {
      deckId: 'reply',
      owner: '2',
      ...link,
    })
  }
  browser = await openTestBrowser()
})
afterAll(async () => {
  await browser?.close()
  await platform.dispose()
})

/** A page whose requests the app answers. */
async function open(path: string, width: number) {
  const page = await browser.newPage({
    locale: 'ja-JP',
    viewport: { width, height: 800 },
  })
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== TEST_ORIGIN)
      return route.fulfill({ contentType: 'text/html', body: 'intercepted' })
    if (url.pathname === '/share.js')
      return route.fulfill({
        contentType: 'text/javascript',
        body: await readFile('public/share.js'),
      })
    const { origin: _origin, ...headers } = await route.request().allHeaders()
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

test.each([375, 1280])(
  'F27-AC93: Given a title and a community name with no place to break, When the viewer opens at %ipx, Then they go on on more lines inside the page, and nothing of them is cut',
  async (width) => {
    const page = await open('/@owner/talk', width)
    const row = page.locator('.related-links li').first()
    const measured = await row.evaluate((element) => {
      const root = document.documentElement
      return {
        pageOverflows: root.scrollWidth > root.clientWidth,
        href: element.querySelector('a')!.getAttribute('href'),
        parts: [
          ...element.querySelectorAll(
            '.related-link-title, .related-link-under',
          ),
        ].map((part) => {
          // Where every letter of it is, seen or not.
          const letters = document.createRange()
          letters.selectNodeContents(part)
          const { right } = letters.getBoundingClientRect()
          return {
            text: part.textContent!.trim(),
            isInside: right <= element.getBoundingClientRect().right + 1,
            lines: letters.getClientRects().length,
          }
        }),
      }
    })
    const lines = width === 375 ? 2 : 1
    expect(measured).toEqual({
      pageOverflows: false,
      href: '/link/group.connpass.com/notes',
      parts: [LONG_TITLE, LONG_NAME].map((text) => ({
        text,
        isInside: true,
        lines: expect.toSatisfy((n: number) => n >= lines),
      })),
    })
    await page.close()
  },
)

test.each([375, 1280])(
  'F27-AC93, F45-AC65: Given a link that is one line, and two with pages of their own, one with a title of one letter and one with none, When the viewer opens at %ipx, Then each way can be pressed within 44px each way, on its sign too, and none comes over another',
  async (width) => {
    const page = await open('/@owner/talk?lang=en', width)
    const ways = page.locator('.related-links a')
    const itsPage = 'Slides with this link'
    expect((await ways.allInnerTexts()).slice(1)).toEqual([
      'alone.example',
      'A',
      itsPage,
      'notes.example',
      itsPage,
    ])
    await readOn(page)
    await ways.last().scrollIntoViewIfNeeded()
    const pressed = await ways.evaluateAll((all) =>
      all.map((way) => {
        const [first] = way.getClientRects()
        const { left, right, top, bottom } = first!
        const isHere = (x: number, y: number) =>
          document.elementFromPoint(x, y)?.closest('a') === way
        const sign = way.querySelector('svg')?.getBoundingClientRect()
        return {
          isWide: right - left >= 44,
          isHigh: bottom - top >= 44,
          isAllItsOwn: [left + 1, (left + right) / 2, right - 1].every((x) =>
            [top + 1, (top + bottom) / 2, bottom - 1].every((y) =>
              isHere(x, y),
            ),
          ),
          isOnSign: sign
            ? isHere(sign.x + sign.width / 2, sign.y + sign.height / 2)
            : null,
        }
      }),
    )
    const own = { isWide: true, isHigh: true, isAllItsOwn: true }
    expect(pressed).toEqual(
      [true, true, true, null, true, null].map((isOnSign) => ({
        ...own,
        isOnSign,
      })),
    )
    await page.close()
  },
)
