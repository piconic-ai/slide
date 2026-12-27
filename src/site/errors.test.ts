import { Hono } from 'hono'
import { defineHandler } from 'hono/handler'
import { HTTPException } from 'hono/http-exception'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import { z } from 'zod'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
import { signIn, testEnv, TEST_ORIGIN } from '../publication/test-support'
import { isServerFault, notFound, onError } from './errors'

const platform = await getPlatformProxy<Env>({ persist: false })
// The top page lists public decks from D1.
beforeAll(() => applyMigrations(platform.env.DB))
const env = testEnv(platform.env)
afterAll(() => platform.dispose())

const get = (path: string, overrides: Partial<Env> = {}) =>
  server.fetch(new Request(`${TEST_ORIGIN}${path}`), {
    ...env,
    ...overrides,
  } as unknown as Env)

test('Given an unknown page, When requested, Then a strict, uncached 404 page is shown', async () => {
  const response = await get('/no-such-page')
  expect(response.status).toBe(404)
  expect(response.headers.get('Content-Type')).toMatch(/^text\/html/)
  expect(response.headers.get('Cache-Control')).toBe('no-store, no-transform')
  expect(response.headers.get('Content-Security-Policy')).toContain(
    "default-src 'none'",
  )
  const page = await response.text()
  expect(page).toContain('<html lang="ja">')
  expect(page).toContain('ページが見つかりません')
  expect(page).toContain('URL が正しいか確かめてください。')
  expect(page).toContain('page-narrow')
  expect(page).toContain('href="/no-such-page?lang=en"')
  expect(page.match(/href="\/"/g)).toHaveLength(2)
  expect(page).not.toContain('<style')
  const stylesheet = response.headers.get('X-Service-Stylesheet')
  expect(stylesheet).toMatch(/^\/components\/assets\/app\.[a-f0-9]+\.css$/)
  expect(page).toContain('href="' + stylesheet + '"')
  expect(response.headers.get('Content-Security-Policy')).toContain(
    "style-src 'self'",
  )
})

test.each([
  ['/no-such-page', 'ページが見つかりません', '/', 'トップページへ'],
  ['/@nobody', 'このページは見つかりません', '/', 'トップページへ'],
  ['/@nobody/talk', 'この資料は公開されていません', '/', 'トップページへ'],
  [
    '/my/slides/none',
    'スライドが見つかりません',
    '/my/slides',
    'スライドの管理へ',
  ],
])(
  'F03-AC261: Given %s, which leads nowhere, When it is opened, Then the mark has "%s" on its slide, and one way on',
  async (path, title, href, name) => {
    const cookie = await signIn(env)
    const response = await server.fetch(
      new Request(TEST_ORIGIN + path, { headers: { Cookie: cookie } }),
      env,
    )
    expect(response.status).toBe(404)
    const page = await response.text()
    const poster = page
      .slice(page.indexOf('class="dead-end"'))
      .split('</main>')[0]!
    expect(poster).toContain(`<h1>${title}</h1>`)
    expect(poster.match(/<a [^>]*>[^<]*<\/a>/g)).toEqual([
      `<a class="button-primary" href="${href}">${name}</a>`,
    ])
  },
)

test('Given an unknown API path, When requested, Then the 404 is JSON', async () => {
  const response = await get('/api/no-such-thing')
  expect(response.status).toBe(404)
  expect(await response.json()).toEqual({
    error: 'Not found',
    code: 'not_found',
  })
})

test('Given maintenance is on, When a page or the API is requested, Then 503 asks to retry later', async () => {
  const page = await get('/my/slides', { MAINTENANCE: 'on' })
  expect(page.status).toBe(503)
  expect(page.headers.get('Retry-After')).toBe('300')
  expect(page.headers.get('X-Frame-Options')).toBe('DENY')
  expect(await page.text()).toContain('メンテナンス中です')
  expect(page.headers.get('Cache-Control')).toBe('no-store, no-transform')
  expect(page.headers.get('Content-Security-Policy')).toContain(
    "default-src 'none'",
  )
  for (const path of ['/', '/auth/github', '/api/slides', '/missing'])
    expect((await get(path, { MAINTENANCE: 'on' })).status).toBe(503)
  const robots = await get('/robots.txt', { MAINTENANCE: 'on' })
  expect(robots.status).toBe(200)
  const api = await get('/api/uploads/x', { MAINTENANCE: 'on' })
  expect(api.status).toBe(503)
  expect(await api.json()).toMatchObject({ code: 'maintenance' })
})

test('Given maintenance is off, When a page is requested, Then it answers as usual', async () => {
  expect((await get('/', { MAINTENANCE: 'off' })).status).toBe(200)
  expect((await get('/')).status).toBe(200)
})

const failing = () => {
  const app = new Hono()
  app.notFound(notFound)
  app.onError(onError)
  app.get('/boom', () => {
    throw new Error('secret request detail')
  })
  app.get('/api/boom', () => {
    throw new Error('secret request detail')
  })
  app.get('/denied', (c) => {
    c.header('WWW-Authenticate', 'Bearer')
    throw new HTTPException(401, { message: 'Sign in' })
  })
  return app
}

test('Given an unexpected error, When it is handled, Then a 500 page hides the cause and the log keeps a bounded message', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    const response = await failing().request('/boom')
    expect(response.status).toBe(500)
    const body = await response.text()
    expect(body).toContain('エラーが発生しました')
    expect(body).not.toContain('secret request detail')
    const api = await failing().request('/api/boom')
    expect(await api.json()).toEqual({
      error: 'Internal error; retry later',
      code: 'server_error',
    })
    const entry = JSON.parse(String(log.mock.calls[0]?.[0]))
    expect(entry).toMatchObject({
      event: 'unhandled_error',
      path: '/boom',
      name: 'Error',
    })
    expect(entry.message.length).toBeLessThanOrEqual(200)
  } finally {
    log.mockRestore()
  }
})

test('Given an error with a cause, When it is handled, Then the log keeps the cause bounded and the page hides it', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    const app = new Hono()
    app.onError(onError)
    app.get('/boom', () => {
      throw new Error('Failed query', {
        cause: new Error(`D1_ERROR: ${'x'.repeat(500)}`),
      })
    })
    app.get('/plain-cause', () => {
      throw new Error('Failed query', { cause: 'not an error object' })
    })
    const response = await app.request('/boom')
    expect(await response.text()).not.toContain('D1_ERROR')
    const entry = JSON.parse(String(log.mock.calls[0]?.[0]))
    expect(entry.cause).toMatch(/^D1_ERROR: x+$/)
    expect(entry.cause.length).toBe(200)
    await app.request('/plain-cause')
    expect(JSON.parse(String(log.mock.calls[1]?.[0]))).not.toHaveProperty(
      'cause',
    )
  } finally {
    log.mockRestore()
  }
})

test('Given a management route that fails, When requested through the server, Then the 500 page is shown', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    // A signed-in request reaches D1, which is missing here.
    const response = await server.fetch(
      new Request(`${TEST_ORIGIN}/my/slides`, {
        headers: { Cookie: await signIn(env) },
      }),
      { ...env, DB: undefined } as unknown as Env,
    )
    expect(response.status).toBe(500)
    expect(response.headers.get('Content-Security-Policy')).toContain(
      "default-src 'none'",
    )
    expect(await response.text()).toContain('エラーが発生しました')
  } finally {
    log.mockRestore()
  }
})

test('Given a deliberate HTTP error, When it is handled, Then its own response is kept', async () => {
  const response = await failing().request('/denied')
  expect(response.status).toBe(401)
  expect(response.headers.get('WWW-Authenticate')).toBe('Bearer')
  expect(await response.text()).toBe('Sign in')
})

test('Given a response that fails its schema, When it is handled, Then the 500 hides the value and the log keeps the issue bounded', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    const app = new Hono()
    app.onError(onError)
    app.get(
      '/api/note',
      defineHandler({ response: z.strictObject({ id: z.string() }) })(() => ({
        id: 'n1',
        secret: 'private value',
      })),
    )
    app.get('/api/upstream', () => {
      throw new HTTPException(502, { cause: new Error('upstream timed out') })
    })
    const response = await app.request('/api/note')
    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({
      error: 'Response validation failed',
    })
    const entry = JSON.parse(String(log.mock.calls[0]?.[0]))
    expect(entry).toMatchObject({
      event: 'server_http_error',
      path: '/api/note',
      status: 500,
    })
    expect(entry.cause).toContain('Unrecognized key: \\"secret\\"')
    expect(entry.cause).not.toContain('private value')
    expect(entry.cause.length).toBeLessThanOrEqual(500)
    expect((await app.request('/api/upstream')).status).toBe(502)
    expect(JSON.parse(String(log.mock.calls[1]?.[0])).cause).toBe(
      'upstream timed out',
    )
  } finally {
    log.mockRestore()
  }
})

test('Given HTTP errors of each class, When judged, Then only a 5xx one or an unexpected error is a server fault', () => {
  expect(isServerFault(new Error('boom'))).toBe(true)
  expect(isServerFault(new HTTPException(500))).toBe(true)
  expect(isServerFault(new HTTPException(503))).toBe(true)
  expect(isServerFault(new HTTPException(451))).toBe(false)
  expect(isServerFault(new HTTPException(404))).toBe(false)
})

test('Given a deliberate 4xx error, When it is handled, Then nothing is logged', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    expect((await failing().request('/denied')).status).toBe(401)
    expect(log).not.toHaveBeenCalled()
  } finally {
    log.mockRestore()
  }
})

test('Given maintenance is on, When a deployment origin is requested, Then content delivery stops too', async () => {
  const id = '0b6f0b55-8c43-4d0e-9a51-3c6a3f0f6a10'
  const overrides = {
    CONTENT_ORIGIN: 'https://content.example',
    MAINTENANCE: 'on',
  }
  for (const url of [
    `https://d-${id}.content.example/index.html`,
    'https://other.content.example/',
  ]) {
    const response = await server.fetch(new Request(url), {
      ...env,
      ...overrides,
    } as unknown as Env)
    expect(response.status).toBe(503)
    expect(response.headers.get('Retry-After')).toBe('300')
    expect(response.headers.get('Cache-Control')).toBe('private, no-store')
  }
})

test('Given maintenance is on, When the cron fires, Then no sweep touches the data', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  const waited: Promise<unknown>[] = []
  try {
    await server.scheduled(
      { scheduledTime: Date.now(), cron: '17 * * * *', noRetry() {} },
      {
        ...env,
        DB: undefined,
        UPLOADS: undefined,
        MAINTENANCE: 'on',
      } as unknown as Env,
      {
        waitUntil: (promise: Promise<unknown>) => waited.push(promise),
        passThroughOnException() {},
        props: {},
      } as unknown as ExecutionContext,
    )
    expect(waited).toHaveLength(0)
    expect(JSON.stringify(log.mock.calls)).toContain(
      'scheduled_skipped_maintenance',
    )
  } finally {
    log.mockRestore()
  }
})
