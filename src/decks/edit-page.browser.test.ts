import { afterAll, beforeAll, expect, test } from 'vitest'
import type { Browser } from 'playwright'
import { getPlatformProxy } from '../test-platform'
import { applyMigrations } from '../db/test-migrations'
import { once } from 'node:events'
import { createServer } from 'node:http'
import server from '../app/routes'
import { signIn, seedPublic, testEnv } from '../publication/test-support'
import { openTestBrowser } from '../test-open-browser'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)
let browser: Browser
let cookie: string
let origin: string
const http = createServer(async (incoming, outgoing) => {
  const chunks: Buffer[] = []
  for await (const chunk of incoming) chunks.push(chunk)
  const headers = new Headers()
  for (const [name, value] of Object.entries(incoming.headers))
    if (typeof value === 'string') headers.set(name, value)
  headers.set('cookie', cookie)
  const response = await server.fetch(
    new Request(new URL(incoming.url ?? '/', origin), {
      method: incoming.method,
      headers,
      body: incoming.method === 'POST' ? Buffer.concat(chunks) : undefined,
    }),
    { ...env, PUBLIC_ORIGIN: origin } as Env,
  )
  outgoing.writeHead(response.status, Object.fromEntries(response.headers))
  outgoing.end(Buffer.from(await response.arrayBuffer()))
})
async function ownerPage(lang: string) {
  const context = await browser.newContext({
    locale: lang,
    javaScriptEnabled: false,
  })
  const page = await context.newPage()
  await page.goto(origin + '/my/slides/talk?lang=' + lang)
  return page
}

beforeAll(async () => {
  await applyMigrations(platform.env.DB)
  cookie = await signIn(env)
  await seedPublic(platform.env.DB, 'talk', 1, 'Talk')
  browser = await openTestBrowser()
  http.listen(0, '127.0.0.1')
  await once(http, 'listening')
  const address = http.address()
  if (!address || typeof address === 'string')
    throw new Error('Missing TCP address')
  origin = 'http://127.0.0.1:' + address.port
})

afterAll(async () => {
  await browser?.close()
  http.closeAllConnections()
  await new Promise<void>((resolve) => http.close(() => resolve()))
  await platform.dispose()
})

test.each(['ja', 'en'])(
  'Given an owner with scripts disabled in %s, When their deletion confirmation is wrong, Then the private error response links back to their editable deck',
  async (lang) => {
    const page = await ownerPage(lang)
    try {
      expect(
        await page
          .getByRole('heading', { name: 'Talk', exact: true })
          .isVisible(),
      ).toBe(true)
      await page.locator('#delete-confirm').fill('other')
      const [res] = await Promise.all([
        page.waitForResponse((r) => r.url().endsWith('/my/slides/talk/delete')),
        page.locator('form[action="/my/slides/talk/delete"] button').click(),
      ])
      expect(res.status()).toBe(400)
      expect(await res.headerValue('cache-control')).toContain(
        'private, no-store',
      )
      await page.getByRole('main').locator('a[href="/my/slides/talk"]').click()
      expect(
        await page
          .getByRole('heading', { name: 'Talk', exact: true })
          .isVisible(),
      ).toBe(true)
    } finally {
      await page.context().close()
    }
  },
)

test('Given the private editor without scripts, When the owner adds and removes a related link, Then the forms persist the title as text and the article section uses the shared sheet', async () => {
  const page = await ownerPage('en')
  try {
    const article = page.locator('[data-deck-frame="article"]')
    expect(await article.locator('style').count()).toBe(0)
    expect(
      await article
        .locator('.article-frame-head')
        .evaluate((el) => getComputedStyle(el).display),
    ).toBe('flex')
    const links = page.locator('[data-deck-frame="links"]')
    const title = 'Notes <draft> & slides'
    await links.locator('#link-url').fill('https://example.org/notes')
    await links.locator('#link-title').fill(title)
    await links.locator('.link-form button').click()
    await links.getByText(title, { exact: true }).waitFor()
    const saved = () =>
      env.DB.prepare('SELECT title FROM related_links WHERE url = ?')
        .bind('https://example.org/notes')
        .first<string>('title')
    expect(await saved()).toBe(title)
    await links.locator('.link-row button').click()
    await links.getByText(title, { exact: true }).waitFor({ state: 'detached' })
    expect(await saved()).toBeNull()
  } finally {
    await page.context().close()
  }
})
