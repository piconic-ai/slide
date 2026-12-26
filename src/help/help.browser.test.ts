import { openTestBrowser } from '../test-open-browser'
import { afterAll, beforeAll, expect, test } from 'vitest'
import type { Browser, BrowserContext, Page } from 'playwright'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { TEST_ORIGIN, testEnv } from '../publication/test-support'
import { HELP_AIMS } from './aims'
import { HELP_CATALOG } from './default-catalog'

// The top page is public/index.html from `pnpm build`; CI builds before testing.
const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)

let browser: Browser
beforeAll(async () => {
  browser = await openTestBrowser()
})
afterAll(async () => {
  await browser?.close()
  await platform.dispose()
})

/** Answers the page's requests from the Worker; nothing leaves the machine. */
async function answerFromWorker(context: BrowserContext) {
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== TEST_ORIGIN) return route.abort()
    // Miniflare's local proxy refuses an Origin outside its own hostnames.
    const { origin: _origin, ...headers } = await route.request().allHeaders()
    const response = await server.fetch(new Request(url, { headers }), env)
    await route.fulfill({
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: Buffer.from(await response.arrayBuffer()),
    })
  })
}

async function open(path: string, width: number, javaScript = true) {
  const context = await browser.newContext({
    viewport: { width, height: 800 },
    locale: 'ja-JP',
    javaScriptEnabled: javaScript,
  })
  await answerFromWorker(context)
  const page = await context.newPage()
  await page.goto(`${TEST_ORIGIN}${path}`)
  return page
}

test('F36-AC29: Given the entrance at 1280px and at 375px, When it is drawn, Then the aims are two columns, then one', async () => {
  for (const [width, columns] of [
    [1280, 2],
    [375, 1],
  ] as const) {
    const page = await open('/help', width)
    const measured = await page.evaluate(() => {
      const aims = [...document.querySelectorAll('.help-aim')]
      const lefts = new Set(
        aims.map((aim) => Math.round(aim.getBoundingClientRect().left)),
      )
      return { aims: aims.length, columns: lefts.size }
    })
    expect(measured).toEqual({ aims: HELP_AIMS.length, columns })
    await page.close()
  }
})

const PAGES = [
  '/help',
  '/help?q=zip',
  '/help?q=nothing-here-xyz',
  `/help?q=${'あ'.repeat(200)}`,
  '/help/start',
  '/help/safety',
  '/help/slides/upload',
  '/help/community/link-rules',
  '/help/sharing/embed-in-blog',
  '/help/safety/external-access',
  '/help/bot',
] as const

test.each(PAGES)(
  'F36-AC29: Given %s at 375px, When it is drawn, Then nothing runs past the screen',
  async (path) => {
    const page = await open(path, 375)
    const measured = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      wide: [...document.querySelectorAll('main *')]
        .filter(
          (element) =>
            element.checkVisibility() &&
            element.getBoundingClientRect().right > 375.5,
        )
        .map((element) =>
          `${element.tagName.toLowerCase()}.${element.className}`.slice(0, 60),
        )
        .slice(0, 5),
    }))
    expect(measured).toEqual({ scrollWidth: 375, wide: [] })
    await page.close()
  },
  20000,
)

test('F36-AC29: Given every article at 375px, When it is drawn, Then none runs past the screen', async () => {
  const page = await open('/help', 375)
  for (const entry of HELP_CATALOG) {
    await page.goto(`${TEST_ORIGIN}${entry.path}`)
    const scrollWidth = await page.evaluate(
      () => document.documentElement.scrollWidth,
    )
    expect([entry.path, scrollWidth]).toEqual([entry.path, 375])
  }
  await page.close()
}, 60000)

test('F36-AC41: Given the links on the entrance, When they are measured, Then each is at least 44px tall to press', async () => {
  const page = await open('/help', 375)
  const heights = await page.evaluate(() =>
    [
      ...document.querySelectorAll(
        '.help-aim > h2 a, .help-links a, .help-contact a',
      ),
    ].map((link) => link.getBoundingClientRect().height),
  )
  expect(heights.length).toBeGreaterThan(8)
  // The sentence of the contact line is text with a link in it; the lists are rows.
  for (const height of heights.slice(0, -1))
    expect(height).toBeGreaterThanOrEqual(44)
  await page.close()
})

test('F36-AC29: Given an article at 1280px, When it is drawn, Then its text keeps to 40em', async () => {
  const page = await open('/help/community/create-community', 1280)
  const widest = await page.evaluate(() =>
    Math.max(
      ...[
        ...document.querySelectorAll('.help-article p, .help-article li'),
      ].map((element) => element.getBoundingClientRect().width),
    ),
  )
  expect(widest).toBeGreaterThan(0)
  expect(widest).toBeLessThanOrEqual(40 * 17 + 1)
  await page.close()
})

/** The marks a page draws before the lines of its lists, one of each kind. */
const listMarks = (page: Page, selector: string) =>
  page.evaluate((selector) => {
    const lists = [...document.querySelectorAll(`${selector} :is(ol, ul)`)]
    return [
      ...new Set(
        lists.map((list) => {
          const style = getComputedStyle(list)
          const room = parseFloat(style.paddingInlineStart) >= 24
          return `${list.tagName} ${style.listStyleType}${room ? '' : ', cut off'}`
        }),
      ),
    ].sort()
  }, selector)

test('F36-AC8, F34-AC5: Given the steps of a help article and the privacy policy, When they are drawn, Then the lines of an ordered list have numbers and the lines of the others have dots', async () => {
  const page = await open('/help/community/create-community', 1280)
  expect(await listMarks(page, '.help-article')).toContain('OL decimal')
  await page.goto(`${TEST_ORIGIN}/help/start/sign-up`)
  expect(await listMarks(page, '.help-article')).toEqual([
    'OL decimal',
    'UL disc',
  ])
  await page.goto(`${TEST_ORIGIN}/privacy`)
  expect(await listMarks(page, '.legal-article')).toEqual([
    'OL decimal',
    'UL disc',
  ])
  await page.context().close()
})
