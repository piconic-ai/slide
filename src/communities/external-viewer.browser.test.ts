import { readFile } from 'node:fs/promises'
import { Hono } from 'hono'
import { chromium, firefox, webkit, type Browser, type Page } from 'playwright'
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  test,
} from 'vitest'
import { discoverExternalPlayer } from './external-oembed-client'
import { openTestBrowser } from '../test-open-browser'
import type { Lang } from '../site/i18n'
import {
  externalViewerPage,
  externalViewerPolicy,
} from './external-viewer-page'

const service = 'https://viewer.example'
const provider = 'https://slides.example'
const player = 'https://player.example/embed/123'
const marp = await readFile(
  'scripts/fixtures/tools/marp/dist/index.html',
  'utf8',
)
let browser: Browser
let page: Page

beforeAll(async () => {
  const engineName = process.env.BROWSER ?? 'chromium'
  const engine = { chromium, firefox, webkit }[engineName]
  if (!engine) throw new Error('Unknown browser: ' + engineName)
  browser = await openTestBrowser(engine)
})
afterAll(async () => {
  await browser.close()
})
beforeEach(async () => {
  page = await browser.newPage({
    viewport: { width: 320, height: 360 },
    hasTouch: true,
  })
})
afterEach(async () => {
  await page.context().close()
})

async function open(
  sourceUrl: string | null,
  playerUrl: string | null = null,
  lang: Lang = 'en',
  originalUrl = sourceUrl ?? '',
  sourceFormat?: 'reveal',
) {
  const view = {
    title: 'Slides <at the source>',
    originalUrl,
    sourceFormat,
    sourceUrl,
    playerUrl,
  }
  const policy = externalViewerPolicy(view)
  const reader = new Hono().get('/reader', (c) =>
    c.html(externalViewerPage(c, view, lang), 200, {
      'Content-Security-Policy': policy,
    }),
  )
  await page.route(service + '/reader', async (route) => {
    const response = await reader.request(route.request().url())
    await route.fulfill({
      headers: Object.fromEntries(response.headers),
      body: await response.text(),
    })
  })
  await page.route(service + '/components/assets/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    await route.fulfill({
      contentType: path.endsWith('.css') ? 'text/css' : 'text/javascript',
      body: await readFile('public' + path),
    })
  })
  await page.goto(service + '/reader')
}

test('F46-AC31: Given external Marp slides, When using the simple viewer or the original keyboard controls, Then the slide shown changes and the original link stays available on a small screen', async () => {
  const source = provider + '/talk.html?theme=dark#2'
  await page.route(provider + '/talk.html*', (route) =>
    route.fulfill({ contentType: 'text/html', body: marp }),
  )
  await open(source)
  const frame = page.frameLocator('iframe')
  const shown = frame.locator('.bespoke-marp-active section')
  await expect.poll(() => shown.getAttribute('id')).toBe('2')
  await page.getByRole('button', { name: 'Next page' }).tap()
  await expect.poll(() => shown.getAttribute('id')).toBe('3')
  await page.getByRole('button', { name: 'Previous page' }).click()
  await expect.poll(() => shown.getAttribute('id')).toBe('2')
  await shown.click()
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => shown.getAttribute('id')).toBe('3')
  expect(
    await page
      .getByRole('link', { name: 'Open original' })
      .getAttribute('href'),
  ).toBe(source)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  )
})

test('F46-AC31: Given an oEmbed player that refuses framing, When a reader selects the simple viewer, Then only the selected source opens and its original links and touch actions work', async () => {
  const source = provider + '/article#intro'
  let loads = 0
  await page.route(player, (route) =>
    route.fulfill({
      contentType: 'text/html',
      headers: { 'X-Frame-Options': 'DENY' },
      body: 'Player',
    }),
  )
  await page.route(provider + '/article', (route) => {
    loads++
    return route.fulfill({
      contentType: 'text/html',
      body: '<button onclick="this.textContent=\'Tapped\'">Touch</button><a href="/notes">Notes</a>',
    })
  })
  await page.route(provider + '/notes', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<h1>Notes</h1>' }),
  )
  const original = 'https://permalink.example/article'
  await open(source, player, 'ja', original)
  const frame = page.frameLocator('iframe')
  expect(loads).toBe(0)
  expect(
    await page.getByRole('link', { name: '配布元を開く' }).getAttribute('href'),
  ).toBe(original)
  await page.getByRole('button', { name: '簡易表示に切り替える' }).tap()
  await frame.getByRole('button', { name: 'Touch' }).tap()
  await expect
    .poll(() => frame.getByRole('button').textContent())
    .toBe('Tapped')
  await frame.getByRole('link', { name: 'Notes' }).click()
  await expect
    .poll(() => frame.getByRole('heading').textContent())
    .toBe('Notes')
  expect(loads).toBe(1)
  expect(await page.getByRole('navigation').count()).toBe(0)
})

test('F46-AC31: Given a source with a slide query, When stepping to the previous page, Then the source keeps its path, other query values, and fragment', async () => {
  const source = provider + '/talk/?theme=dark&slide=2#reading'
  await page.route(provider + '/talk/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<h1>Talk</h1>' }),
  )
  await open(source)
  await page.getByRole('button', { name: 'Previous page' }).click()
  await expect
    .poll(() =>
      page
        .frames()
        .find((f) => f.parentFrame())
        ?.url(),
    )
    .toBe(provider + '/talk/?theme=dark&slide=1#reading')
  expect(
    await page.getByRole('button', { name: 'Previous page' }).isDisabled(),
  ).toBe(true)
  expect(await page.locator('iframe').getAttribute('sandbox')).toBe(
    'allow-scripts allow-same-origin',
  )
})

test('F46-AC31: Given a self-hosted module player without cross-origin headers, When opened in the viewer, Then its own script and storage work at its original origin', async () => {
  const origin = new URL(player).origin
  await page.route(player, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<output>Waiting for module</output><script type="module" src="/deck.js" onerror="document.querySelector(\'output\').textContent=\'Module failed\'"></script>',
    }),
  )
  await page.route(origin + '/deck.js', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: "localStorage.setItem('theme', 'dark'); document.querySelector('output').textContent = localStorage.getItem('theme');",
    }),
  )
  await open(provider + '/talk.html', player)
  const result = page.frameLocator('iframe').locator('output')
  await expect.poll(() => result.textContent()).toBe('dark')
})

async function revealFixture(dist: 'dist' | 'dist-hash' | 'dist-vertical') {
  // reveal.js switches to its scrolling layout on narrow screens.
  await page.setViewportSize({ width: 1280, height: 720 })
  const files = [
    ['index.html', 'text/html'],
    ['dist/reveal.js', 'text/javascript'],
    ['dist/reset.css', 'text/css'],
    ['dist/reveal.css', 'text/css'],
  ]
  if (dist === 'dist') files.push(['dist/theme/black.css', 'text/css'])
  for (const [file, contentType] of files) {
    const body = await readFile(
      'scripts/fixtures/tools/revealjs/' + dist + '/' + file,
    )
    await page.route(
      (url) => url.origin === provider && url.pathname === '/talk/' + file,
      (route) => route.fulfill({ contentType, body }),
    )
  }
}

test.each([
  ['dist-hash', ''],
  ['dist', ''],
  ['dist-hash', '#/'],
] as const)(
  'F46-AC31: Given the first reveal.js slide (%s %s), When the reader moves forward and back, Then the second and first slides appear',
  async (dist, hash) => {
    await revealFixture(dist)
    const source = provider + '/talk/index.html' + hash
    await open(source, null, 'en', source, 'reveal')
    const shown = page
      .frameLocator('iframe')
      .locator('.slides > section.present h2')
    await expect
      .poll(() => shown.allTextContents())
      .toContain('一ページ目 alpha')
    const next = page.getByRole('button', { name: 'Next page' })
    expect(await next.isVisible()).toBe(true)
    await next.click()
    await expect
      .poll(() => shown.allTextContents())
      .toContain('二ページ目 bravo')
    await page.getByRole('button', { name: 'Previous page' }).click()
    await expect
      .poll(() => shown.allTextContents())
      .toContain('一ページ目 alpha')
  },
)

test('F46-AC30 F46-AC31: Given a reveal.js deck with an HTTP Link player, When switching to the simple viewer and requesting the next page, Then the reader sees slide two', async () => {
  await revealFixture('dist-hash')
  const url = provider + '/talk/index.html'
  const markup = await readFile(
    'scripts/fixtures/tools/revealjs/dist-hash/index.html',
    'utf8',
  )
  const view = await discoverExternalPlayer(
    url,
    service,
    'https://content.example',
    {
      addresses: async () => ['1.1.1.1'],
      fetch: async (request) =>
        request.url === url
          ? new Response(markup, {
              headers: {
                'Content-Type': 'text/html',
                Link: '</oembed>; rel="alternate"; type="application/json+oembed"',
              },
            })
          : Response.json({
              type: 'rich',
              html: `<iframe src="${player}"></iframe>`,
            }),
    },
  )
  if (!view.sourceUrl || !view.playerUrl)
    throw Error('Expected a provider player')
  await page.route(player, (route) =>
    route.fulfill({ contentType: 'text/html', body: '<p>Provider player</p>' }),
  )
  await open(view.sourceUrl, view.playerUrl, 'en', url, view.sourceFormat)
  await page.getByRole('button', { name: 'Use simple viewer' }).click()
  const shown = page
    .frameLocator('iframe')
    .locator('.slides > section.present h2')
  await expect.poll(() => shown.textContent()).toContain('alpha')
  await page.getByRole('button', { name: 'Next page' }).click()
  await expect.poll(() => shown.textContent()).toContain('bravo')
  expect(await page.locator('iframe').getAttribute('src')).toBe(url + '#/1')
})

test('F46-AC31: Given Marp opened at its bare address, When the reader requests the next page, Then it shows slide two', async () => {
  const source = provider + '/marp'
  await page.route(source, (route) =>
    route.fulfill({ contentType: 'text/html', body: marp }),
  )
  await open(source)
  const shown = page
    .frameLocator('iframe')
    .locator('.bespoke-marp-active section')
  await expect.poll(() => shown.getAttribute('id')).toBe('1')
  await page.getByRole('button', { name: 'Next page' }).click()
  await expect.poll(() => shown.getAttribute('id')).toBe('2')
})

test('F46-AC31: Given horizontal reveal.js slides after a redirect, When changing pages in the wrapper, Then zero-based slide hashes use the final source and the link keeps the registered URL', async () => {
  await revealFixture('dist-hash')
  const original = 'https://permalink.example/deck'
  await open(provider + '/talk/index.html#/2', null, 'en', original)
  const shown = page
    .frameLocator('iframe')
    .locator('.slides > section.present h2')
  await expect
    .poll(() => shown.allTextContents())
    .toContain('三ページ目 charlie')
  const next = page.getByRole('button', { name: 'Next page' })
  expect(await next.isVisible()).toBe(true)
  await next.click()
  await expect.poll(() => shown.textContent()).toContain('delta')
  await page.getByRole('button', { name: 'Previous page' }).click()
  await expect
    .poll(() => shown.allTextContents())
    .toContain('三ページ目 charlie')
  expect(
    await page
      .getByRole('link', { name: 'Open original' })
      .getAttribute('href'),
  ).toBe(original)
})

test('F46-AC31: Given a vertical reveal.js address, When the slides open, Then the original controls can navigate the stack', async () => {
  await revealFixture('dist-vertical')
  await open(provider + '/talk/index.html#/1/1')
  expect(await page.getByRole('navigation').count()).toBe(0)
  const inside = page.frameLocator('iframe')
  const shown = inside.locator('section.present > section.present h2')
  await expect
    .poll(() => shown.allTextContents())
    .toContain('三ページ目 charlie')
  await shown.click()
  await page.keyboard.press('ArrowDown')
  await expect.poll(() => shown.textContent()).toContain('delta')
})

test('Given a source whose destination cannot be framed, When opening the viewer, Then it offers only the registered link and makes no script or frame request', async () => {
  const original = 'https://permalink.example/deck'
  const requests: string[] = []
  page.on('request', (request) => requests.push(request.url()))
  await open(null, null, 'ja', original)
  expect(
    await page.getByRole('link', { name: '配布元を開く' }).getAttribute('href'),
  ).toBe(original)
  expect(await page.locator('iframe, script').count()).toBe(0)
  expect(
    await page.getByText('この資料は配布元でご覧ください。').isVisible(),
  ).toBe(true)
  expect(externalViewerPolicy({ sourceUrl: null, playerUrl: null })).toContain(
    "frame-src 'none'",
  )
  expect(requests).toEqual([
    service + '/reader',
    expect.stringMatching(
      /\/components\/assets\/external-viewer\.[a-f0-9]+\.css$/,
    ),
  ])
})

test('F46-AC31: Given scripts are disabled, When a provider player opens, Then its initial frame and the original link work without request buttons', async () => {
  await page.context().close()
  page = await browser.newPage({ javaScriptEnabled: false })
  const fetched: string[] = []
  await page.route(player, async (route) => {
    fetched.push(route.request().url())
    await route.fulfill({
      contentType: 'text/html',
      body: '<title>Provider</title><p>Provider slide</p>',
    })
  })
  await open(provider + '/document', player)
  expect(await page.frameLocator('iframe').locator('p').innerText()).toBe(
    'Provider slide',
  )
  expect(
    await page
      .getByRole('link', { name: 'Open original' })
      .getAttribute('href'),
  ).toBe(provider + '/document')
  expect(await page.getByRole('button').count()).toBe(0)
  expect(fetched).toEqual([player])
})
