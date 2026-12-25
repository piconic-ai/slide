import type { Browser, Page } from 'playwright'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
import { TEST_ORIGIN, testEnv } from '../publication/test-support'
import { openTestBrowser } from '../test-open-browser'
import { stylesApplied } from '../test-page-ready'
import { getPlatformProxy } from '../test-platform'

// Which files a page loads, whether its policy lets them in and how far the
// layout moves when they arrive are decided by the browser alone.
vi.setConfig({ testTimeout: 60_000 })

const platform = await getPlatformProxy<Env>({ persist: false })
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env
let browser: Browser
beforeAll(async () => {
  await applyMigrations(platform.env.DB)
  browser = await openTestBrowser()
})
afterAll(async () => {
  await browser?.close()
  await platform.dispose()
})

/** Opens a page of the service; its font files wait for `arrive`, which says whether they come at all. */
async function open(path: string, width: number, arrive: Promise<boolean>) {
  const page = await browser.newPage({ viewport: { width, height: 900 } })
  const files = new Map<string, number>()
  const elsewhere: string[] = []
  const blocked: string[] = []
  page.on('console', (message) => {
    if (/Content Security Policy/.test(message.text()))
      blocked.push(message.text())
  })
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== TEST_ORIGIN) {
      elsewhere.push(url.href)
      return route.abort()
    }
    // A font is asked for with an Origin header, which Miniflare's assets
    // refuse unless it is Miniflare's own.
    const { origin: _origin, ...asked } = await route.request().allHeaders()
    const response = await server.fetch(
      new Request(url, { headers: asked }),
      env,
    )
    const body = Buffer.from(await response.arrayBuffer())
    if (url.pathname.startsWith('/fonts/')) {
      files.set(url.pathname, body.length)
      if (!(await arrive)) return route.fulfill({ status: 404 })
    }
    return route.fulfill({
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body,
    })
  })
  // The load event waits for the files, so it is not waited for here.
  await page.goto(`${TEST_ORIGIN}${path}`, { waitUntil: 'domcontentloaded' })
  await stylesApplied(page)
  return { page, files, elsewhere, blocked }
}

/** Settles once the files the page asked for have come or failed: the load event waits for them. */
async function facesSettled(page: Page) {
  await page.waitForLoadState('load')
  await page.evaluate(async () => {
    await document.fonts.ready
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    )
  })
}

/** The faces the browser draws an element in, and whether the page brought them. */
async function facesOf(page: Page, selector: string) {
  const client = await page.context().newCDPSession(page)
  await client.send('DOM.enable')
  await client.send('CSS.enable')
  const { root } = await client.send('DOM.getDocument')
  const { nodeId } = await client.send('DOM.querySelector', {
    nodeId: root.nodeId,
    selector,
  })
  const { fonts } = await client.send('CSS.getPlatformFontsForNode', { nodeId })
  // Text that is not drawn has no face, and would pass for any.
  expect(fonts).not.toEqual([])
  return fonts.map((font) => [font.familyName, font.isCustomFont] as const)
}

test('F03-AC222: Given a Japanese and an English page, When they are opened, Then headings and buttons are in the faces of the service, from its own origin, at no more than 180 KB, and English needs the Latin face alone', async () => {
  const now = Promise.resolve(true)
  const japanese = await open('/help', 1280, now)
  await facesSettled(japanese.page)
  for (const words of ['main h1', 'main button'])
    expect(await facesOf(japanese.page, words)).toEqual([
      [expect.stringMatching(/^LINE Seed JP/), true],
    ])
  // What is read stays in the face of the device, and so does what is written.
  for (const words of ['main .help-aim-summary', 'main .help-links a'])
    for (const [, custom] of await facesOf(japanese.page, words))
      expect(custom).toBe(false)
  // The service's own words are all in the two main files of Japanese.
  expect([...japanese.files.keys()].sort()).toEqual([
    expect.stringMatching(/^\/fonts\/outfit\./),
    expect.stringMatching(/^\/fonts\/seed-700\./),
    expect.stringMatching(/^\/fonts\/seed-800\./),
  ])
  const total = [...japanese.files.values()].reduce((a, b) => a + b, 0)
  expect(total).toBeLessThanOrEqual(180 * 1024)

  const english = await open('/help?lang=en', 1280, now)
  await facesSettled(english.page)
  for (const words of ['main h1', 'main button'])
    expect(await facesOf(english.page, words)).toEqual([
      [expect.stringMatching(/^Outfit/), true],
    ])
  expect([...english.files.keys()]).toEqual([
    expect.stringMatching(/^\/fonts\/outfit\./),
  ])
  for (const { elsewhere, blocked } of [japanese, english])
    expect([...elsewhere, ...blocked]).toEqual([])
})

test('F03-AC222: Given a name with a kanji that no word of the service has, When it shows in a heading, Then a small file brings it, after the page has been drawn', async () => {
  const { page, files } = await open('/help', 1280, Promise.resolve(true))
  await facesSettled(page)
  const before = files.size
  await page
    .locator('main h1')
    .evaluate((heading) => (heading.textContent = '髙'))
  await expect.poll(() => files.size).toBe(before + 1)
  expect([...files.keys()].at(-1)).toMatch(/\/800-9a80\.woff2$/)
  await expect
    .poll(() => facesOf(page, 'main h1'))
    .toEqual([[expect.stringMatching(/^LINE Seed JP/), true]])
  // The sheet with the rules for names does not hold the page back.
  expect(
    await page
      .locator('link[href*="/assets/names."]')
      .evaluate((link) => link.parentElement?.tagName),
  ).toBe('BODY')
})

test.each([
  ['/help', 390],
  ['/help', 1280],
  ['/help?lang=en', 390],
  ['/help?lang=en', 1280],
])(
  'F03-AC223: Given %s at %d px whose font files come late, or not at all, When it is read, Then the words show in a face of the device, and when the files come the layout moves by at most 0.1',
  async (path, width) => {
    const inDevice = async (page: Page) => {
      for (const [, custom] of await facesOf(page, 'main h1'))
        expect(custom).toBe(false)
    }
    const never = await open(path, width, Promise.resolve(false))
    await facesSettled(never.page)
    expect(never.files.size).toBeGreaterThan(0)
    await inDevice(never.page)

    let arrive = (_came: boolean) => {}
    const { page } = await open(
      path,
      width,
      new Promise<boolean>((resolve) => {
        arrive = resolve
      }),
    )
    await page.locator('main h1').waitFor()
    await inDevice(page)
    await page.evaluate(() => {
      const moved = { value: 0 }
      Object.assign(window, { moved })
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries())
          moved.value += (entry as unknown as { value: number }).value
      }).observe({ type: 'layout-shift' })
    })
    arrive(true)
    await facesSettled(page)
    for (const [, custom] of await facesOf(page, 'main h1'))
      expect(custom).toBe(true)
    const moved = await page.evaluate(
      () => (window as unknown as { moved: { value: number } }).moved.value,
    )
    expect(moved).toBeLessThanOrEqual(0.1)
  },
)
