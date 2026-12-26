import { drizzle } from 'drizzle-orm/d1'
import type { Page, Request } from 'playwright'
import { beforeAll, expect, test } from 'vitest'
import server from '../app/routes'
import { encodeEvent } from '../translations/stream-events'
import { READING_TRANSLATION_STABLE_MS } from './reading-translation'
import {
  english,
  firstScreen,
  openReading,
  original,
  readingTranslationTests,
  type ReadingWindow,
  recorded,
  waitTranslated,
} from './test-reading-translation'

const { seedSlides, withReader } = await readingTranslationTests(
  server,
  drizzle,
  process.env.BROWSER,
  true,
)
const title = '海辺の発表'
const six = [1, 2, 3, 4, 5, 6]
beforeAll(async () => {
  await seedSlides('reverse', title, 6)
  await seedSlides('rapid', title, 30)
})

type Submission = { page: number; texts: string[] }
function batch(request: Request): Submission[] {
  return request.postDataJSON().pages
}
const streams = (requests: Request[]) =>
  requests.filter((r) => r.url().endsWith('/stream'))

function expectMainBatch(requests: Request[]) {
  expect(streams(requests).map(batch)).toEqual([
    [1, 2, 3].map((page) => ({ page, texts: [title, `第${page}章`] })),
  ])
}

async function respond(page: Page) {
  await page.route('**/api/public/translations/**/stream', (route) => {
    const events = batch(route.request()).map(({ page }) =>
      encodeEvent({
        event: 'page',
        page,
        status: 'translated',
        source: 'ja',
        texts: ['Chapter', String(page)],
      }),
    )
    return route.fulfill({
      contentType: 'text/event-stream',
      body: events.join('') + encodeEvent({ event: 'done' }),
    })
  })
}

declare global {
  interface Window {
    waitForReadingPage: (n: number) => Promise<void>
  }
}

// Keep real POSTs observable. Playwright fulfills a whole response at once,
// so gate its individual events at the browser's response body boundary.
function gatedBody() {
  if (window !== top) return
  const send = window.fetch.bind(window)
  window.fetch = async (input, init) => {
    const response = await send(input, init)
    if (!response.url.endsWith('/stream')) return response
    const events = (await response.text()).trimEnd().split('\n\n')
    const done = events.pop()
    let cancelled = false
    const body = new ReadableStream({
      cancel() {
        cancelled = true
      },
      async start(controller) {
        const write = (event: string) =>
          controller.enqueue(new TextEncoder().encode(event + '\n\n'))
        await Promise.all(
          events.map(async (event) => {
            const { page } = JSON.parse(event.split('data: ')[1])
            await window.waitForReadingPage(page)
            if (!cancelled) write(event)
          }),
        )
        if (cancelled) return
        if (done) write(done)
        controller.close()
      },
    })
    return new Response(body, { headers: response.headers })
  }
}

async function advance(page: Page, speed: number) {
  const column = page.locator('.reading-pages')
  const motion = await column.evaluate(async (column, rate) => {
    const boxes = column.querySelectorAll('.reading-page')
    const stride =
      boxes[1].getBoundingClientRect().top -
      boxes[0].getBoundingClientRect().top
    const end = column.scrollHeight - column.clientHeight
    if (stride <= 0 || end <= 0) throw new Error('Missing scrolling range')
    let gap = 0
    const tick = () => new Promise<number>((r) => requestAnimationFrame(r))
    const start = await tick()
    let previous = start
    while (column.scrollTop < end - 1) {
      const now = await tick()
      gap = Math.max(gap, now - previous)
      previous = now
      column.scrollTop = Math.min(end, ((now - start) * stride * rate) / 1000)
    }
    column.scrollTop = end
    await tick()
    return { stride, gap, speed: (1000 * end) / stride / (previous - start) }
  }, speed)
  console.log('Vertical reading', motion)
  // Allow a late final frame but keep pauses below the stable-view delay.
  const maxGap = (READING_TRANSLATION_STABLE_MS * 2) / 3
  expect(motion.gap).toBeLessThanOrEqual(maxGap)
  expect(motion.speed).toBeGreaterThanOrEqual(speed * 0.85)
  expect(motion.speed).toBeLessThanOrEqual(speed * 1.15)
}

async function history(page: Page) {
  return page.evaluate(() => {
    const current: Window = window
    return (current as ReadingWindow).changes
  })
}

async function painted(page: Page, numbers: number[], texts: string[]) {
  await expect
    .poll(async () => {
      const rows = await recorded(page)
      return numbers.map(
        (n) => rows.findLast((s) => s.n === n && !s.obscured)?.text,
      )
    })
    .toEqual(texts)
}

async function checkPaint(page: Page, required: number[], slow: boolean) {
  const changes = await history(page)
  const samples = await recorded(page)
  for (const n of required) {
    expect(changes[n]?.at(-1)?.text).toBe(english(n))
    expect(samples.some((s) => s.n === n && s.text === english(n))).toBe(true)
  }
  for (const [key, rows] of Object.entries(changes)) {
    const n = Number(key)
    const ids = new Set(rows.map((row) => row.documentId))
    expect(ids.size).toBe(1)
    expect(ids.has(undefined)).toBe(false)
    const texts = rows.map((row) => row.text)
    const from = original(title, n)
    if (texts[0] === from) texts.shift()
    if (texts.length) expect(texts).toEqual([english(n)])
  }
  const loaded = samples.filter((s) => s.at >= changes[s.n]?.[0]?.at)
  // At one page per second the recorder sees them all. At ten, how many it sees
  // is up to how often the machine draws; those it must see are `required`.
  if (slow) expect(new Set(loaded.map((s) => s.n)).size).toBe(6)
  expect(loaded.filter((s) => s.obscured || !s.text || !s.height)).toEqual([])
  if (slow)
    expect(loaded.filter((s) => s.n > 4 && s.text !== english(s.n))).toEqual([])
}

test('F50-AC194 F50-AC195 F50-AC200: Given a portrait reader, When translations arrive out of order and the reader advances one page per second, Then originals are readable and translated frames stay translated', async () => {
  const gates = six.map(() => Promise.withResolvers<void>())
  async function prepare(page: Page) {
    await respond(page)
    await page.exposeFunction(
      'waitForReadingPage',
      (n: number) => gates[n - 1].promise,
    )
    await page.addInitScript(gatedBody)
  }
  try {
    await withReader(
      'reverse',
      async (page, _model, posts) => {
        await expect.poll(() => streams(posts.requests).length).toBe(1)
        expectMainBatch(posts.requests)
        const start = posts.requests.length
        await openReading(page, 6)
        const expected = six.map((n) => original(title, n))
        const headings = async () => {
          const rows = await history(page)
          return six.map((n) => rows[n]?.at(-1)?.text)
        }
        await expect.poll(headings).toEqual(expected)
        await painted(page, firstScreen, expected.slice(0, 4))
        async function deliver(n: number) {
          gates[n - 1].resolve()
          expected[n - 1] = english(n)
          await expect.poll(headings).toEqual(expected)
          await painted(page, firstScreen, expected.slice(0, 4))
        }
        // The visible frames join the main stream. Only a new current page
        // can start a second stream while that batch is still open.
        for (const n of [3, 1, 2]) await deliver(n)
        // The page on the screen leads. Those below it go in the order in which
        // their texts came.
        const vertical = () =>
          streams(posts.requests.slice(start)).map((r) => {
            const [onScreen, ...below] = batch(r).map((p) => p.page)
            return [onScreen, ...below.sort((a: number, b: number) => a - b)]
          })
        await expect.poll(vertical).toEqual([[4, 5, 6]])
        for (const n of [4, 6, 5]) await deliver(n)
        await advance(page, 1)
        await checkPaint(page, six, true)
        expect(vertical()).toEqual([[4, 5, 6]])
      },
      false,
      prepare,
    )
  } finally {
    for (const gate of gates) gate.resolve()
  }
}, 40_000)

test('F50-AC232: Given thirty distinct pages at 390 by 844, When scrolling at ten pages per second, Then at most thirteen vertical page submissions include both stops', async () => {
  await withReader(
    'rapid',
    async (page, _model, posts) => {
      const main = page.frameLocator('iframe#deck').locator('svg.current h1')
      await expect.poll(() => main.textContent()).toBe(english(1))
      await posts.waitForIdle()
      expectMainBatch(posts.requests)
      const start = posts.requests.length
      await openReading(page, 30)
      const first = [...six, 7]
      const last = [25, 26, 27, 28, 29, 30]
      await waitTranslated(page, first)
      await painted(page, firstScreen, firstScreen.map(english))
      await advance(page, 10)
      await waitTranslated(page, last)
      const tail = last.slice(2)
      await painted(page, tail, tail.map(english))
      await posts.waitForIdle()
      const vertical = posts.requests.slice(start)
      const pages = streams(vertical).flatMap(batch)
      const batches = vertical.map((r) => ({
        url: r.url(),
        at: r.timing().startTime,
        target: r.postDataJSON().target,
        pages: batch(r)?.map((p) => p.page),
      }))
      console.log('F50-AC232', {
        posts: vertical.length,
        total: pages.length,
        batches,
      })
      expect(streams(vertical)).toHaveLength(vertical.length)
      expect(batches.every((b) => b.target === 'en')).toBe(true)
      expect(pages.length).toBeGreaterThan(0)
      expect(pages.length).toBeLessThanOrEqual(13)
      for (const { page, texts } of pages)
        expect(texts).toEqual([title, `第${page}章`])
      await checkPaint(page, [...firstScreen, ...tail], false)
    },
    false,
    respond,
  )
}, 40_000)
