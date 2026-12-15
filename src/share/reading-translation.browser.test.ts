// The model is a stand-in. These tests do not establish that Workers AI works.
import { drizzle } from 'drizzle-orm/d1'
import {
  chromium,
  firefox,
  webkit,
  type Browser,
  type Page,
  type Route,
} from 'playwright'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import server from '../app/routes'
import { uploadFiles } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { openTestBrowser } from '../test-open-browser'
import { pageReady, stylesApplied } from '../test-page-ready'
import { getPlatformProxy } from '../test-platform'
import { pageKeyOf } from '../translations/page-key'
import { TRANSLATION_VERSION, type ChatMessage } from '../translations/prompt'
import { savePageTranslation } from '../translations/store'
import { READING_TRANSLATION_POSITION_EVENT } from './viewer-translation-events'

const engineName = process.env.BROWSER ?? 'chromium'
const engine = { chromium, webkit, firefox }[engineName]
if (!engine) throw new Error(`Unknown BROWSER: ${engineName}`)
const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env
let browser: Browser

const original = (title: string, n: number) => `${title} 第${n}章`
const english = (n: number) => `Chapter ${n}`

async function seedSlides(slug: string, title: string, count: number) {
  const id = await seedPublic(db, slug, 1, title)
  const slides = Array.from(
    { length: count },
    (_, i) => `<svg data-marpit-svg="" viewBox="0 0 640 360">
    <foreignObject width="640" height="360"><section id="${i + 1}"><h1>${original(title, i + 1)}</h1></section></foreignObject>
    </svg>`,
  )
  const body = `<!doctype html><html lang="ja"><head><meta charset="utf-8">
    <script src="/_preview/pages.js"></script>
    <style>body { margin:0; background:white; color:black }
    svg { display:none; width:100% }
    svg.current { display:block }</style>
    </head><body>${slides.join('')}
    <script>
      const section = document.getElementById(location.hash.slice(1) || '1')
      section.closest('svg').classList.add('current')
    </script></body></html>`
  const bytes = new TextEncoder().encode(body)
  const key = id + '/0/lease'
  await platform.env.UPLOADS.put(key, body)
  await drizzle(db)
    .insert(uploadFiles)
    .values({
      deployment_id: id,
      id: '0',
      path: 'index.html',
      size: bytes.length,
      sha256: Buffer.from(
        await crypto.subtle.digest('SHA-256', bytes),
      ).toString('hex'),
      media_type: 'text/html; charset=utf-8',
      object_key: key,
    })
}

const longTitle = '長い発表'
beforeAll(async () => {
  await applyMigrations(db)
  await signIn(env)
  await seedSlides('held', '最初の発表', 8)
  await seedSlides('late', '遅い発表', 8)
  await seedSlides('unwatched', '監視のない発表', 8)
  await seedSlides('long', longTitle, 30)
  browser = await openTestBrowser(engine)
})
afterAll(async () => {
  await browser?.close()
  await platform.dispose()
})

function gateModel() {
  const gate = Promise.withResolvers<void>()
  const run = vi.fn(
    async (_model: string, input: { messages: readonly ChatMessage[] }) => {
      const user = input.messages.find((m) => m.role === 'user')
      if (!user) throw new Error('Missing user message')
      const { texts } = JSON.parse(user.content) as { texts: string[] }
      await gate.promise
      const content = JSON.stringify({
        source: 'ja',
        texts: texts.map((text) =>
          english(Number(text.match(/第(\d+)章/)?.[1])),
        ),
      })
      return { choices: [{ message: { content } }] }
    },
  )
  return { run, open: () => gate.resolve() }
}

async function serve(route: Route, environment: Env) {
  const request = route.request()
  const url = new URL(request.url())
  if (url.origin !== TEST_ORIGIN && !url.hostname.endsWith('.content.example'))
    return route.abort()
  const headers = await request.allHeaders()
  if (
    url.origin === TEST_ORIGIN &&
    url.pathname.startsWith('/components/') &&
    headers.origin === TEST_ORIGIN
  )
    delete headers.origin
  if (request.isNavigationRequest() && request.frame().parentFrame())
    headers['sec-fetch-dest'] ??= 'iframe'
  const body = request.postDataBuffer()
  if (body) headers['content-length'] = String(body.length)
  if (
    request.method() === 'POST' &&
    url.origin === TEST_ORIGIN &&
    new URL(request.frame().url()).origin === TEST_ORIGIN
  )
    headers['sec-fetch-site'] ??= 'same-origin'
  const response = await server.fetch(
    new Request(url, {
      method: request.method(),
      headers,
      body: body ? new Uint8Array(body) : undefined,
      redirect: 'manual',
    }),
    environment,
  )
  await route.fulfill({
    status: response.status,
    headers: Object.fromEntries(response.headers),
    body: Buffer.from(await response.arrayBuffer()),
  })
}

async function withReader(
  slug: string,
  use: (page: Page, model: ReturnType<typeof gateModel>) => Promise<void>,
) {
  const model = gateModel()
  const environment = {
    ...env,
    AI: { run: model.run },
    TRANSLATION_LIMITS: {
      uncheckedSentencesAccepted: true,
      monthlyBudgetUnits: 1000,
      authorMonthlyBudgetUnits: 1000,
      unitsPerMillionChars: 100,
      authorWindowSeconds: 3600,
      authorPagesPerWindow: 100,
      maxSentences: 50,
      maxSentenceChars: 200,
      maxTotalChars: 2000,
    },
  } as unknown as Env
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    locale: 'en-US',
    colorScheme: 'light',
  })
  try {
    await context.route('**/*', (route) => serve(route, environment))
    const page = await context.newPage()
    if (slug === 'late') await page.clock.install({ time: 0 })
    if (slug === 'long') model.open()
    await page.addInitScript(watchHeading)
    await page.goto(`${TEST_ORIGIN}/@owner/${slug}?lang=en`)
    await pageReady(page)
    await stylesApplied(page)
    await use(page, model)
  } finally {
    model.open()
    await context.close()
  }
}

type Heading = { at: number; text: string }
type Sample = {
  at: number
  n: number
  opacity: number
  background: string
  x: number
  y: number
  height: number
}
type ReadingWindow = Window & {
  heading: () => string
  samples: Sample[]
  changes: Record<number, Heading[]>
}

// Report transitions at their source time, not the later time the parent handles the message.
function watchHeading() {
  if (window === top || !location.hostname.endsWith('.content.example')) return
  function heading() {
    const el = document.querySelector('svg.current h1')
    if (!el) return ''
    const rect = el.getBoundingClientRect()
    const css = getComputedStyle(el)
    if (
      rect.width <= 0 ||
      rect.height <= 0 ||
      rect.bottom <= 0 ||
      rect.top >= innerHeight ||
      rect.right <= 0 ||
      rect.left >= innerWidth ||
      css.color === 'rgba(0, 0, 0, 0)' ||
      !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
    )
      return ''
    return el.textContent ?? ''
  }
  Object.assign(window, { heading })
  let last = ''
  function report() {
    const text = heading()
    if (last === text) return
    last = text
    parent.postMessage(
      {
        kind: 'reading-heading',
        text,
        at: performance.timeOrigin + performance.now(),
      },
      '*',
    )
  }
  new MutationObserver(report).observe(document, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
  })
  function tick() {
    report()
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

function watchColumn() {
  const column = document.querySelector<HTMLElement>('.reading-pages')!
  const samples: Sample[] = []
  const changes: Record<number, Heading[]> = {}
  Object.assign(window, { samples, changes })
  addEventListener('message', (event) => {
    if (event.data?.kind !== 'reading-heading') return
    const frame = Array.from(
      column.querySelectorAll<HTMLIFrameElement>('iframe.reading-frame'),
    ).find((el) => el.contentWindow === event.source)
    if (!frame) return
    const n = Array.from(column.children).indexOf(frame.parentElement!) + 1
    const history = (changes[n] ??= [])
    history.push({ at: event.data.at, text: event.data.text })
  })
  function tick() {
    const viewport = column.getBoundingClientRect()
    const at = performance.timeOrigin + performance.now()
    Array.from(column.children).forEach((box, i) => {
      const bounds = box.getBoundingClientRect()
      if (
        bounds.bottom <= viewport.top ||
        bounds.top >= viewport.bottom ||
        !bounds.height
      )
        return
      const frame = box.querySelector('iframe.reading-frame')
      const rect = frame?.getBoundingClientRect() ?? bounds
      const css = frame && getComputedStyle(frame)
      const opacity =
        css && css.visibility === 'visible' ? Number(css.opacity) : 0
      samples.push({
        at,
        n: i + 1,
        opacity,
        background: getComputedStyle(box).backgroundColor,
        x: rect.x - viewport.x,
        y: rect.y - viewport.y + column.scrollTop,
        height: rect.height,
      })
    })
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

const frames = (page: Page) =>
  page.locator('.reading-page iframe.reading-frame')

async function openReading(page: Page, count: number) {
  await page.evaluate(watchColumn)
  await page
    .getByRole('button', { name: 'Vertical reading', exact: true })
    .click()
  await expect.poll(() => page.locator('.reading-page').count()).toBe(count)
}

async function visibleHeading(page: Page, n: number) {
  const handle = await page
    .locator('.reading-page')
    .nth(n - 1)
    .locator('iframe')
    .elementHandle()
  const frame = await handle.contentFrame()
  if (!frame) throw new Error('Missing reading frame ' + n)
  return frame.evaluate(
    () => (window as unknown as ReadingWindow).heading?.() ?? '',
  )
}

async function waitTranslated(page: Page, numbers: number[]) {
  await expect
    .poll(() =>
      page.evaluate((ns) => {
        const w = window as unknown as ReadingWindow
        return ns.map((n) => {
          const frame = document
            .querySelectorAll('.reading-page')
            [n - 1]?.querySelector('iframe')
          return frame && getComputedStyle(frame).opacity === '1'
            ? w.changes[n]?.at(-1)?.text
            : ''
        })
      }, numbers),
    )
    .toEqual(numbers.map(english))
}

const firstScreen = [1, 2, 3, 4]
const firstRange = [...firstScreen, 5, 6, 7]
const lastRange = [25, 26, 27, 28, 29, 30]

async function recorded(page: Page) {
  const { samples, changes } = await page.evaluate(() => {
    const { samples, changes } = window as unknown as ReadingWindow
    return { samples, changes }
  })
  return samples.map((sample) => {
    const history = changes[sample.n] ?? []
    const text =
      history.findLast((change) => change.at <= sample.at)?.text ?? ''
    return { ...sample, text }
  })
}

function counts(samples: Awaited<ReturnType<typeof recorded>>) {
  const visible = samples.filter((s) => s.opacity > 0)
  return {
    original: visible.filter((s) => s.text && s.text !== english(s.n)).length,
    blank: samples.filter((s) => !s.opacity || !s.text).length,
    black: samples.filter(
      (s) =>
        !s.opacity &&
        ['rgb(0, 0, 0)', 'rgba(0, 0, 0, 0)'].includes(s.background),
    ).length,
  }
}

test('F50-AC73 F50-AC77 F50-AC78: Given white Japanese slides and an English reader, When vertical reading opens and translations arrive, Then the visible frames stay in place without showing originals or black backgrounds', async () => {
  await withReader('held', async (page, model) => {
    await openReading(page, 8)
    await expect
      .poll(() => model.run.mock.calls.length)
      .toBeGreaterThanOrEqual(firstScreen.length)
    const headings = () =>
      Promise.all(firstScreen.map((n) => visibleHeading(page, n)))
    expect(await headings()).toEqual(
      firstScreen.map((n) => original('最初の発表', n)),
    )
    await page.waitForFunction((ns) => {
      const { changes } = window as unknown as ReadingWindow
      return ns.every((n) => changes[n]?.at(-1)?.text)
    }, firstScreen)
    const waiting = await recorded(page)
    for (const n of firstScreen) {
      const held = waiting.filter((s) => s.n === n && s.opacity === 0)
      expect(held.length).toBeGreaterThan(0)
      expect(held.some((s) => s.text === original('最初の発表', n))).toBe(true)
    }
    model.open()
    await waitTranslated(page, firstScreen)
    expect(await headings()).toEqual(firstScreen.map(english))
    await page.waitForFunction(() => {
      const { samples } = window as unknown as ReadingWindow
      return samples.slice(-4).filter((s) => s.opacity === 1).length === 4
    })
    const samples = await recorded(page)
    console.log(
      'F50-AC77 F50-AC78',
      JSON.stringify({ samples: samples.length, ...counts(samples) }),
    )
    for (const n of firstScreen) {
      const rows = samples.filter((s) => s.n === n)
      expect(rows.some((s) => s.opacity === 1 && s.text === english(n))).toBe(
        true,
      )
      expect(counts(rows)).toMatchObject({ original: 0, black: 0 })
      // Ignore the initial scale adjustment, but require a stable baseline before translation.
      const settled = rows.findIndex(
        (row, i) =>
          i > 0 &&
          row.height === rows[i - 1].height &&
          row.opacity === 0 &&
          rows[i - 1].opacity === 0,
      )
      expect(settled).toBeGreaterThan(0)
      expect(
        new Set(rows.slice(settled).map((s) => [s.x, s.y, s.height].join(',')))
          .size,
      ).toBe(1)
    }
  })
})

test('F50-AC79 F50-AC80: Given a delayed translation, When four seconds elapse and the answer arrives later, Then the original becomes readable and the frame never hides again', async () => {
  await withReader('late', async (page, model) => {
    await page.clock.pauseAt(new Date(60_000))
    await openReading(page, 8)
    const first = frames(page).first()
    await expect
      .poll(() => first.getAttribute('data-reading-hold-started'))
      .toBe('')
    const opacity = () => first.evaluate((el) => getComputedStyle(el).opacity)
    await page.clock.fastForward(3999)
    expect(await opacity()).toBe('0')
    expect(await first.getAttribute('data-translation-hold')).toBe('')
    await page.clock.runFor(1)
    expect(await opacity()).toBe('1')
    expect(await first.getAttribute('data-translation-hold')).toBeNull()
    expect(await visibleHeading(page, 1)).toBe(original('遅い発表', 1))
    await page.clock.resume()
    await page.waitForFunction(() => {
      const { samples } = window as unknown as ReadingWindow
      return samples.some((s) => s.n === 1 && s.opacity === 1)
    })
    await expect.poll(() => model.run.mock.calls.length).toBeGreaterThan(0)
    model.open()
    await expect.poll(() => visibleHeading(page, 1)).toBe(english(1))
    await waitTranslated(page, [1])
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
    )
    const rows = (await recorded(page)).filter((s) => s.n === 1)
    const shown = rows.findIndex((s) => s.opacity === 1)
    expect(shown).toBeGreaterThan(0)
    const hiddenAgain = rows.slice(shown).filter((s) => s.opacity !== 1).length
    console.log(
      'F50-AC79 F50-AC80',
      JSON.stringify({ samples: rows.length, hiddenAgain }),
    )
    expect(hiddenAgain).toBe(0)
    expect(await opacity()).toBe('1')
  })
})

test('F50-AC79: Given no position events reach the translation watcher, When a reading frame loads, Then CSS reveals its original after four seconds without JavaScript releasing the hold', async () => {
  await withReader('unwatched', async (page, model) => {
    model.open()
    await page.evaluate((name) => {
      document.addEventListener(
        name,
        (event) => event.stopImmediatePropagation(),
        true,
      )
    }, READING_TRANSLATION_POSITION_EVENT)
    await openReading(page, 8)
    const first = frames(page).first()
    await expect
      .poll(() => first.getAttribute('data-reading-hold-started'))
      .toBe('')
    const before = await first.evaluate((frame) => {
      const opacity = getComputedStyle(frame).opacity
      const animation = frame
        .getAnimations()
        .find(
          (item) =>
            item instanceof CSSAnimation &&
            item.animationName === 'translation-hold-release',
        )
      if (!animation) throw new Error('Missing reading hold animation')
      const timing = animation.effect?.getTiming()
      animation.finish()
      return { opacity, delay: timing?.delay, duration: timing?.duration }
    })
    expect(before).toEqual({ opacity: '0', delay: 4000, duration: 0 })
    expect(
      await first.evaluate((frame) => getComputedStyle(frame).opacity),
    ).toBe('1')
    expect(await first.getAttribute('data-translation-hold')).toBe('')
    expect(await visibleHeading(page, 1)).toBe(original('監視のない発表', 1))
  })
})

async function scrollThrough(page: Page, speed: number) {
  return page.locator('.reading-pages').evaluate((column, speed) => {
    const boxes = column.querySelectorAll('.reading-page')
    const stride =
      boxes[1].getBoundingClientRect().top -
      boxes[0].getBoundingClientRect().top
    const end = column.scrollHeight - column.clientHeight
    return new Promise<{ stride: number; pagesPerSecond: number }>(
      (resolve) => {
        let start: number | undefined
        function step(now: number) {
          start ??= now
          const elapsed = (now - start) / 1000
          const distance = elapsed * stride * speed
          column.scrollTop = Math.min(distance, end)
          if (distance < end) requestAnimationFrame(step)
          else
            requestAnimationFrame(() =>
              resolve({ stride, pagesPerSecond: end / stride / elapsed }),
            )
        }
        requestAnimationFrame(step)
      },
    )
  }, speed)
}

test('F50-AC83: Given 30 pages, When the reader scrolls to the end at ten pages per second, Then vertical reading makes at most 13 translation requests including both stops', async () => {
  await withReader('long', async (page) => {
    let requests = 0
    await page.route('**/api/public/translations/**', async (route) => {
      const request = route.request()
      if (
        request.method() === 'POST' &&
        (await page.evaluate(() =>
          document.documentElement.classList.contains('reading-open'),
        ))
      )
        requests++
      await route.fallback()
    })
    await openReading(page, 30)
    await waitTranslated(page, firstRange)
    const motion = await scrollThrough(page, 10)
    await waitTranslated(page, lastRange)
    console.log('F50-AC83', JSON.stringify({ ...motion, requests }))
    expect(motion.pagesPerSecond).toBeCloseTo(10, 0)
    expect(requests).toBeGreaterThan(0)
    expect(requests).toBeLessThanOrEqual(13)
  })
}, 40_000)

test('F50-AC82: Given 30 saved translations, When the reader scrolls at one page per second, Then every page enters the screen translated without a blank or original frame', async () => {
  for (let n = 1; n <= 30; n++) {
    const key = await pageKeyOf({
      sentences: [original(longTitle, n)],
      target: 'en',
      version: TRANSLATION_VERSION,
    })
    await savePageTranslation(db, {
      key,
      translation: { kind: 'translated', texts: [english(n)] },
      now: 1,
    })
  }
  await withReader('long', async (page, model) => {
    await openReading(page, 30)
    await waitTranslated(page, firstScreen)
    const motion = await scrollThrough(page, 1)
    await waitTranslated(page, lastRange)
    const entering = (await recorded(page)).filter((s) => s.n > 4)
    const stats = counts(entering)
    console.log(
      'F50-AC82',
      JSON.stringify({ ...motion, frames: entering.length, ...stats }),
    )
    expect(motion.pagesPerSecond).toBeCloseTo(1, 1)
    expect(new Set(entering.map((s) => s.n)).size).toBe(26)
    expect(stats).toMatchObject({ original: 0, blank: 0 })
    expect(model.run).not.toHaveBeenCalled()
  })
}, 60_000)
