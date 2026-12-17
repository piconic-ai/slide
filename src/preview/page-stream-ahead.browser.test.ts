import { readFile } from 'node:fs/promises'
import { drizzle } from 'drizzle-orm/d1'
import type { Page } from 'playwright'
import { beforeAll, expect, test } from 'vitest'
import server from '../app/routes'
import { injectPageScript } from '../pages/inject'
import { pageScript } from '../pages/script'
import { TEST_ORIGIN } from '../publication/test-support'
import { readingTranslationTests } from '../share/test-reading-translation'
import { encodeEvent } from '../translations/stream-events'

const { seedSlides, withReader } = await readingTranslationTests(
  server,
  drizzle,
  process.env.BROWSER,
  true,
)
beforeAll(async () => {
  await seedSlides('static', 'Static', 3)
  await seedSlides('peitho', 'Peitho', 5)
})

type Row = { page: number; texts: string[] }
declare global {
  interface Window {
    nextPageEvent: (page: number) => Promise<void>
    rawPages: (Row & { at: number })[]
  }
}

// Keep the POST observable, but release its SSE records one read at a time.
function observe() {
  if (window !== top) return
  window.rawPages = []
  let at = 0
  addEventListener('message', ({ data, source }) => {
    const deck = document.querySelector<HTMLIFrameElement>('#deck')
    if (source !== deck?.contentWindow) return
    if (data?.type === 'slide:page') at = data.page
    if (data?.type === 'slide:text')
      for (const { page, texts } of [data, ...(data.ahead ?? [])])
        window.rawPages.push({ page, texts, at })
  })
  const send = window.fetch.bind(window)
  window.fetch = async (input, init) => {
    const response = await send(input, init)
    if (!response.url.endsWith('/stream')) return response
    const events = (await response.text()).trimEnd().split('\n\n')
    let cancelled = false
    const body = new ReadableStream(
      {
        cancel() {
          cancelled = true
        },
        async pull(controller) {
          const event = events.shift()
          if (!event) return controller.close()
          const { page } = JSON.parse(event.split('data: ')[1])
          await window.nextPageEvent(page ?? 0)
          if (!cancelled)
            controller.enqueue(new TextEncoder().encode(event + '\n\n'))
        },
      },
      { highWaterMark: 0 },
    )
    return new Response(body, { headers: response.headers })
  }
}

async function fixture(page: Page, peitho: boolean, files: Promise<void>) {
  const dir = peitho
    ? 'scripts/fixtures/tools/peitho/dist'
    : 'scripts/fixtures/verify-slide/static'
  const html = await readFile(dir + '/index.html', 'utf8')
  const body = injectPageScript(html, pageScript(TEST_ORIGIN))!
  const loaded = new Set<string>()
  const asset =
    /(?:slides\/[\w-]+\.html|manifest\.json|peitho\.css|theme-fonts\/[\w-]+\.woff2)$/
  await page.route(/https:\/\/[^/]+\.content\.example\//, async (route) => {
    if (route.request().isNavigationRequest())
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body })
    const path = new URL(route.request().url()).pathname
    const file = path.match(asset)?.[0]
    if (!file) return route.abort()
    // Peitho itself loads every slide before mounting the first one.
    if (file.startsWith('slides/') && loaded.has(file)) await files
    loaded.add(file)
    return route.fulfill({ path: dir + '/' + file })
  })
  await page.route('**/translations/**/stream', (route) => {
    const pages: Row[] = route.request().postDataJSON().pages
    const records = pages.reverse().map(({ page, texts }) =>
      encodeEvent({
        event: 'page',
        page,
        status: 'translated',
        source: 'ja',
        texts: texts.map(() => 'Translated-' + page),
      }),
    )
    return route.fulfill({
      contentType: 'text/event-stream',
      body: records.join('') + encodeEvent({ event: 'done' }),
    })
  })
}

test.each([
  {
    ac: 'F50-AC198',
    slug: 'static',
    start: 1,
    original: 'HTML スライドを、',
  },
  {
    ac: 'F50-AC198 F50-AC199',
    slug: 'peitho/3',
    start: 3,
    original: '三ページ目 charlie',
  },
])(
  '$ac: Given $slug, When a prefetched page opens, Then its raw sentences match and no duplicate POST is needed',
  async ({ slug, start, original }) => {
    const peitho = start === 3
    const files = Promise.withResolvers<void>()
    const first = Promise.withResolvers<void>()
    const reads: number[] = []
    async function prepare(page: Page) {
      await page.exposeFunction('nextPageEvent', (n: number) => {
        reads.push(n)
        if (n === start) return first.promise
      })
      await page.addInitScript(observe)
      await fixture(page, peitho, files.promise)
    }
    const next = start + 1
    const expected = [start, next, next + 1]
    const raw = (page: Page, at = start) =>
      page.evaluate(
        ([n, at]) =>
          window.rawPages.find((p) => p.page === n && p.at === at)?.texts,
        [next, at],
      )
    await withReader(
      slug,
      async (page, _, posts) => {
        const deck = page.frameLocator('iframe#deck')
        const selector = peitho ? '#peitho-canvas h1' : 'section:visible h1'
        const heading = deck.locator(selector)
        const groups = () =>
          posts.requests
            .filter((r) => r.url().endsWith('/stream'))
            .map((r) => r.postDataJSON().pages.map((p: Row) => p.page))
        await expect.poll(() => reads.includes(start)).toBe(true)
        expect(groups()).toEqual(peitho ? [[3]] : [[1, 2, 3]])
        if (!peitho) expect(reads).toEqual([3, 2, 1])
        await heading.waitFor({ state: 'visible' })
        expect(await heading.innerText()).toContain(original)
        files.resolve()
        await expect.poll(() => raw(page)).toBeDefined()
        first.resolve()
        const text = () => heading.innerText()
        await expect.poll(text).toContain('Translated-' + start)
        await expect
          .poll(() => reads.at(-1) === 0 && reads.filter(Boolean).sort())
          .toEqual(expected)
        const before = await raw(page)
        expect(before?.length).toBeGreaterThan(0)
        async function advanceTo(n: number) {
          await deck.locator('body').dispatchEvent('keydown', {
            key: 'ArrowRight',
            bubbles: true,
          })
          await expect.poll(text).toContain('Translated-' + n)
          // Give work queued by the text reply a chance to send before leaving.
          await page.evaluate(
            () =>
              new Promise<void>((done) => requestAnimationFrame(() => done())),
          )
        }
        await advanceTo(next)
        expect(await raw(page, next)).toEqual(before)
        await advanceTo(next + 1)
        if (peitho) {
          const beyond = await page.evaluate(() =>
            window.rawPages.filter((p) => p.page > 5),
          )
          expect(beyond).toEqual([])
        }
        await posts.waitForIdle()
        expect(groups().flat().sort()).toEqual(expected)
      },
      false,
      prepare,
      () => {
        files.resolve()
        first.resolve()
      },
    )
  },
  40_000,
)
