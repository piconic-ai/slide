// The model is a stand-in. These tests do not establish that Workers AI works.
import { wordsAtOnce } from './test-slides-first'
import type { drizzle as connect } from 'drizzle-orm/d1'
import {
  chromium,
  firefox,
  webkit,
  type Browser,
  type Page,
  type Request as BrowserRequest,
  type Route,
} from 'playwright'
import { afterAll, beforeAll, expect, vi } from 'vitest'
import type app from '../app/routes'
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
import { ASSETS_DIRECTORY, resolvedWorker } from '../test-worker-config'
import type { ChatMessage } from '../translations/prompt'
import { modelLines, readModelInput } from '../translations/test-model'

export const original = (title: string, n: number) => `${title} 第${n}章`
export const english = (n: number) => `Chapter ${n}`

export async function readingTranslationTests(
  server: typeof app,
  drizzle: typeof connect,
  engineName = 'chromium',
  stream = false,
) {
  const engine = { chromium, webkit, firefox }[engineName]
  if (!engine) throw new Error(`Unknown BROWSER: ${engineName}`)
  const worker = stream && (await resolvedWorker('production'))
  const platform = await getPlatformProxy<Env>({
    persist: false,
    ...(worker && {
      assetsDirectory: ASSETS_DIRECTORY.production,
      worker: {
        ...worker,
        env: {
          ...worker.env,
          TRANSLATION_STREAM: { type: 'text', value: 'on' },
        },
      },
    }),
  })
  const { DB: db, UPLOADS: uploads } = platform.env
  const env = {
    ...testEnv(platform.env),
    CONTENT_ORIGIN: 'https://content.example',
  } as unknown as Env
  let browser: Browser

  async function seedSlides(slug: string, title: string, count: number) {
    const id = await seedPublic(db, slug, 1, title)
    const heading = (n: number) =>
      stream
        ? `<span>${title}</span> <span>第${n}章</span>`
        : original(title, n)
    const slides = Array.from(
      { length: count },
      (_, i) => `<svg data-marpit-svg="" viewBox="0 0 640 360">
    <foreignObject width="640" height="360"><section id="${i + 1}"><h1>${heading(i + 1)}</h1></section></foreignObject>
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
    await uploads.put(key, body)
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

  beforeAll(async () => {
    await applyMigrations(db)
    await signIn(env)
    browser = await openTestBrowser(engine)
  })
  afterAll(async () => {
    await browser?.close()
    await platform.dispose()
  })

  async function withReader(
    slug: string,
    use: (
      page: Page,
      model: ReturnType<typeof gateModel>,
      posts: ReturnType<typeof trackTranslationPosts>,
    ) => Promise<void>,
    clock = slug === 'late',
    prepare?: (page: Page) => Promise<void>,
    beforeClose?: () => void,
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
      await context.route('**/*', (route) => serve(route, environment, server))
      // What is drawn is looked at from the first picture on.
      await context.addInitScript(wordsAtOnce)
      const page = await context.newPage()
      const posts = trackTranslationPosts(page)
      if (clock) await page.clock.install({ time: 0 })
      if (slug === 'long' || stream) model.open()
      await page.addInitScript(watchHeading, stream)
      await prepare?.(page)
      await page.goto(`${TEST_ORIGIN}/@owner/${slug}?lang=en`)
      await pageReady(page)
      await stylesApplied(page)
      await use(page, model, posts)
    } finally {
      model.open()
      beforeClose?.()
      await context.close()
    }
  }

  return { db, seedSlides, withReader }
}

function trackTranslationPosts(page: Page) {
  const requests: BrowserRequest[] = []
  const pending = new Set<BrowserRequest>()
  page.on('request', (request) => {
    if (
      request.method() === 'POST' &&
      request.url().includes('/api/public/translations/')
    ) {
      requests.push(request)
      pending.add(request)
    }
  })
  const finish = (request: BrowserRequest) => pending.delete(request)
  page.on('requestfinished', finish)
  page.on('requestfailed', finish)
  return {
    requests,
    async waitForIdle() {
      await expect.poll(() => pending.size).toBe(0)
    },
  }
}

function gateModel() {
  const gate = Promise.withResolvers<void>()
  const run = vi.fn(
    async (_model: string, input: { messages: readonly ChatMessage[] }) => {
      const { pages } = readModelInput(input.messages)
      await gate.promise
      const content = modelLines(pages, 'ja', (text) =>
        english(Number(text.match(/第(\d+)章/)?.[1])),
      )
      return { choices: [{ message: { content } }] }
    },
  )
  return { run, open: () => gate.resolve() }
}

async function serve(route: Route, environment: Env, server: typeof app) {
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

type Heading = { at: number; text: string; documentId?: string }
type Sample = {
  at: number
  n: number
  opacity: number
  background: string
  x: number
  y: number
  height: number
  obscured?: boolean
}
export type ReadingWindow = Window & {
  heading: () => string
  samples: Sample[]
  changes: Record<number, Heading[]>
}

// Report transitions at their source time, not the later time the parent handles the message.
function watchHeading(stream = false) {
  if (stream && window === top) Object.assign(window, { readingStream: true })
  if (window === top || !location.hostname.endsWith('.content.example')) return
  const documentId = stream ? crypto.randomUUID() : undefined
  function obscured(el: Element) {
    const css = getComputedStyle(el)
    return (
      css.color !== 'rgb(0, 0, 0)' ||
      css.opacity !== '1' ||
      css.filter !== 'none' ||
      !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
    )
  }
  function heading() {
    const el = document.querySelector('svg.current h1')
    if (!el) return ''
    if (
      stream &&
      (document.querySelector('[data-slide-translation-mask]') ||
        getComputedStyle(document.body).backgroundColor !==
          'rgb(255, 255, 255)' ||
        obscured(el) ||
        Array.from(el.querySelectorAll('span')).some(obscured))
    )
      return ''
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
  let last = stream ? undefined : ''
  function report() {
    if (last === undefined && !document.querySelector('svg.current h1')) return
    const text = heading()
    if (last === text) return
    last = text
    parent.postMessage(
      {
        kind: 'reading-heading',
        documentId,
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

export function watchColumn() {
  const stream = 'readingStream' in window
  const column = document.querySelector<HTMLElement>('.reading-pages')!
  const boxes = () => column.querySelectorAll(':scope > .reading-page')
  const samples: Sample[] = []
  const changes: Record<number, Heading[]> = {}
  Object.assign(window, { samples, changes })
  addEventListener('message', (event) => {
    if (event.data?.kind !== 'reading-heading') return
    const frame = Array.from(
      column.querySelectorAll<HTMLIFrameElement>('iframe.reading-frame'),
    ).find((el) => el.contentWindow === event.source)
    if (!frame) return
    const n = Array.from(boxes()).indexOf(frame.parentElement!) + 1
    if (n === 0) return
    const history = (changes[n] ??= [])
    const { at, text, documentId } = event.data
    history.push({ at, text, documentId })
  })
  function obscured(el: Element) {
    const css = getComputedStyle(el)
    return (
      el.hasAttribute('data-translation-hold') ||
      css.opacity !== '1' ||
      css.visibility !== 'visible' ||
      css.filter !== 'none' ||
      css.transitionDuration.split(',').some((v) => parseFloat(v) !== 0)
    )
  }
  function tick() {
    const viewport = column.getBoundingClientRect()
    const at = performance.timeOrigin + performance.now()
    boxes().forEach((box, i) => {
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
        obscured: stream && (!frame || obscured(frame) || obscured(box)),
      })
    })
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

export const frames = (page: Page) =>
  page.locator('.reading-page iframe.reading-frame')

export async function openReading(page: Page, count: number) {
  await page.evaluate(watchColumn)
  await page
    .getByRole('button', { name: 'Vertical reading', exact: true })
    .click()
  await expect.poll(() => page.locator('.reading-page').count()).toBe(count)
}

export async function visibleHeading(page: Page, n: number) {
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

export async function waitTranslated(page: Page, numbers: number[]) {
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

export const firstScreen = [1, 2, 3, 4]

export async function recorded(page: Page) {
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
