import { Hono } from 'hono'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
import { siteHeaders } from './middleware'
import { testEnv, TEST_ORIGIN } from '../publication/test-support'

const platform = await getPlatformProxy<Env>({ persist: false })
// The top page lists public decks from D1.
beforeAll(() => applyMigrations(platform.env.DB))
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env
afterAll(() => platform.dispose())

const get = (path: string) =>
  server.fetch(new Request(`${TEST_ORIGIN}${path}`), env)

test.each(['/', '/auth/owner', '/my/slides', '/api/slides', '/missing'])(
  'Given the management origin, When %s is requested, Then baseline security headers are set',
  async (path) => {
    const response = await get(path)
    expect(response.headers.get('Strict-Transport-Security')).toMatch(
      /^max-age=\d+; includeSubDomains$/,
    )
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(response.headers.get('X-Frame-Options')).toBe('DENY')
    expect(response.headers.get('Referrer-Policy')).toBe('no-referrer')
    expect(response.headers.get('Cross-Origin-Opener-Policy')).toBe(
      'same-origin',
    )
    expect(response.headers.get('Cross-Origin-Resource-Policy')).toBe(
      'same-origin',
    )
  },
)

test.each([
  '/auth/owner',
  '/my/slides',
  '/api/slides',
  '/uploads/x',
  '/missing',
])(
  'Given a private path, When %s is requested, Then it is marked noindex',
  async (path) => {
    const response = await get(path)
    expect(response.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
  },
)

test('Given the top page, When requested, Then it is not marked noindex', async () => {
  const response = await get('/')
  expect(response.status).toBe(200)
  expect(response.headers.get('X-Robots-Tag')).toBeNull()
})

test('Given robots.txt, When requested, Then private paths are disallowed', async () => {
  const response = await get('/robots.txt')
  expect(response.status).toBe(200)
  expect(response.headers.get('Content-Type')).toMatch(/^text\/plain/)
  expect(await response.text()).toContain('Disallow: /my/')
})

test('Given a handler with its own CSP, When it responds, Then the CSP is kept and the managed headers win', async () => {
  const app = new Hono()
  app.use(siteHeaders)
  app.get('/', (c) => {
    c.header('Content-Security-Policy', "default-src 'none'")
    c.header('X-Frame-Options', 'SAMEORIGIN')
    return c.text('ok')
  })
  const response = await app.request('/')
  expect(response.headers.get('Content-Security-Policy')).toBe(
    "default-src 'none'",
  )
  expect(response.headers.get('X-Frame-Options')).toBe('DENY')
})

test('Given a deployment origin, When robots.txt is requested, Then the management route is not served', async () => {
  const response = await server.fetch(
    new Request(
      'https://d-0b6f0b55-8c43-4d0e-9a51-3c6a3f0f6a10.content.example/robots.txt',
    ),
    env,
  )
  expect(await response.text()).not.toContain('Disallow: /my/')
  expect(response.headers.get('X-Frame-Options')).toBeNull()
  expect(response.headers.get('Cross-Origin-Opener-Policy')).toBeNull()
})

test.each(['/', '/terms', '/my/slides', '/uploads/x', '/missing'])(
  'Given a management HTML page, When %s is requested, Then Cloudflare may not rewrite its body',
  async (path) => {
    // Given the zone's Web Analytics would inject a beacon into HTML
    const response = await get(path)
    // Then the page is HTML marked no-transform, and other directives stay
    expect(response.headers.get('Content-Type')).toMatch(/^text\/html/)
    const directives = (response.headers.get('Cache-Control') ?? '')
      .split(',')
      .map((d) => d.trim())
    expect(directives).toContain('no-transform')
    if (path === '/uploads/x') expect(directives).toContain('no-store')
  },
)

test.each(['/api/slides', '/robots.txt'])(
  'Given a management response that is not HTML, When %s is requested, Then edge compression stays allowed',
  async (path) => {
    const response = await get(path)
    expect(response.headers.get('Cache-Control') ?? '').not.toContain(
      'no-transform',
    )
  },
)

test('Given the top page was seen, When it is revalidated, Then the 304 keeps no-transform', async () => {
  const etag = (await get('/')).headers.get('ETag') ?? ''
  expect(etag).not.toBe('')
  const response = await server.fetch(
    new Request(`${TEST_ORIGIN}/`, { headers: { 'If-None-Match': etag } }),
    env,
  )
  expect(response.status).toBe(304)
  expect(response.headers.get('Cache-Control')).toContain('no-transform')
})
