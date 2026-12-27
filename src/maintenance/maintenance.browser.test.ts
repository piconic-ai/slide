import { afterAll, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
import { saveNotice } from './notice-store'
import { noticeCache } from './notice-middleware'
import { TEST_ORIGIN, testEnv } from '../publication/test-support'
import { openTestBrowser } from '../test-open-browser'

const platform = await getPlatformProxy<Env>({ persist: false })
afterAll(() => platform.dispose())

test('F38-AC12 F38-AC18 F38-AC28: Given a held service with Assets down, When a reader switches language without JavaScript, Then one styled document opens each time and help is reachable', async () => {
  const env = {
    ...testEnv(platform.env),
    MAINTENANCE: 'on;reason=database',
    ASSETS: { fetch: async () => new Response(null, { status: 502 }) },
  } as unknown as Env
  const browser = await openTestBrowser()
  try {
    const page = await browser.newPage({
      javaScriptEnabled: false,
      viewport: { width: 390, height: 844 },
    })
    const requests: string[] = []
    await page.route('**/*', async (route) => {
      const req = route.request()
      requests.push(req.url())
      const response = await server.fetch(
        new Request(req.url(), { headers: await req.allHeaders() }),
        env,
      )
      await route.fulfill({
        status: response.status,
        headers: Object.fromEntries(response.headers),
        body: await response.text(),
      })
    })
    const path = '/my/slides?tab=all'
    const url = TEST_ORIGIN + path
    expect((await page.goto(url))?.status()).toBe(503)
    expect(await page.locator('h1').textContent()).toBe('メンテナンス中です')
    const links = page.locator('main a')
    expect(await links.count()).toBe(4)
    for (const link of await links.all())
      expect((await link.boundingBox())?.height).toBeGreaterThanOrEqual(44)
    // A browser alone draws a heading at 700.
    expect(
      await page
        .locator('h1')
        .evaluate((el) => getComputedStyle(el).fontWeight),
    ).toBe('800')
    expect(await page.locator('html').evaluate((el) => el.scrollWidth)).toBe(
      390,
    )
    await page.locator('.language summary').click()
    await page.getByRole('link', { name: 'English' }).click()
    expect(await page.locator('h1').textContent()).toBe('Under maintenance')
    expect(await page.locator('html').getAttribute('lang')).toBe('en')
    expect(requests).toEqual([url, url + '&lang=en'])
    await page.locator('main').getByRole('link', { name: 'Help' }).click()
    expect(new URL(page.url()).pathname).toBe('/help')
    expect(await page.locator('h1').textContent()).toMatch(/Help|ヘルプ/)
    // The files the help asks for, its faces say, may still be on their way.
    await page.unrouteAll({ behavior: 'ignoreErrors' })
  } finally {
    await browser.close()
  }
})

test('F38-AC27: Given a scheduled notice, when a narrow reader opens the top without JavaScript, the shared stylesheet presents one notice before the header and a full-size help link', async () => {
  const env = testEnv(platform.env)
  await applyMigrations(env.DB)
  const now = Math.floor(Date.now() / 1000)
  await saveNotice(
    env.DB,
    { startsAt: now + 3600, endsAt: now + 7200, reason: 'update' },
    now,
  )
  noticeCache.forget()
  const browser = await openTestBrowser()
  try {
    const page = await browser.newPage({
      javaScriptEnabled: false,
      viewport: { width: 375, height: 800 },
    })
    await page.route('**/*', async (route) => {
      const response = await server.fetch(
        new Request(route.request().url(), {
          headers: await route.request().allHeaders(),
        }),
        env,
      )
      await route.fulfill({
        status: response.status,
        headers: Object.fromEntries(response.headers),
        body: Buffer.from(await response.arrayBuffer()),
      })
    })
    for (const lang of ['ja', 'en']) {
      const response = await page.goto(TEST_ORIGIN + '/?lang=' + lang)
      expect(response?.status()).toBe(200)
      const band = page.locator('.maintenance-band[role="status"]')
      expect(await band.count()).toBe(1)
      expect(
        await page.locator('.maintenance-band + header.site-header').count(),
      ).toBe(1)
      expect(await band.locator('time[datetime]').count()).toBe(2)
      expect(await band.getByRole('link').getAttribute('href')).toBe(
        '/help/safety/maintenance',
      )
      expect(
        (await band.getByRole('link').boundingBox())?.height,
      ).toBeGreaterThanOrEqual(44)
      expect(await page.locator('style').allTextContents()).not.toEqual(
        expect.arrayContaining([expect.stringContaining('.maintenance-band')]),
      )
      expect(
        await page
          .locator('link[rel="stylesheet"][data-service-stylesheet]')
          .count(),
      ).toBe(1)
    }
  } finally {
    await browser.close()
    noticeCache.forget()
  }
})
