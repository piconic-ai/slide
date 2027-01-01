import { drizzle } from 'drizzle-orm/d1'
import { chromium, firefox, webkit, type Browser } from 'playwright'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { seedCommunity } from '../communities/test-communities'
import { citations } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  INVITED_ID,
  OWNER_ID,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { openTestBrowser } from '../test-open-browser'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const env = testEnv(platform.env)
let browser: Browser

beforeAll(async () => {
  await applyMigrations(db)
  await signIn(env, 'alice')
  await signIn(env, 'bob', { id: INVITED_ID })
  await seedPublic(db, 'keynote', 1, 'Keynote', OWNER_ID)
  const reply = await seedPublic(db, 'reply', 2, 'Reply', INVITED_ID)
  await drizzle(db).insert(citations).values({
    deployment_id: reply,
    target_handle: 'alice',
    target_slug: 'keynote',
    target_page: 2,
  })
  await seedCommunity(db, {
    id: 31,
    handle: 'kanagawapm',
    name: 'Kanagawa.pm',
    links: ['https://kanagawapm.connpass.com/'],
    creator: OWNER_ID,
  })
  const name = process.env.BROWSER ?? 'chromium'
  const engine = { chromium, firefox, webkit }[name]
  if (!engine) throw new Error('Unknown browser: ' + name)
  browser = await openTestBrowser(engine)
})
afterAll(async () => {
  await browser?.close()
  await platform.dispose()
})

test.each([
  [375, false],
  [1280, true],
] as const)(
  'F24-AC22, F30-AC34, F31-AC9, F03-AC302: Given a visitor at %ipx with JavaScript %s, when they follow profile tabs from citations to communities, then both lists work and show the correct author and administrator',
  async (width, javaScriptEnabled) => {
    const page = await browser.newPage({
      javaScriptEnabled,
      viewport: { width, height: 800 },
      locale: 'en-US',
    })
    try {
      await page.route('**/*', async (route) => {
        const request = route.request()
        const url = new URL(request.url())
        if (url.origin !== TEST_ORIGIN) return route.abort()
        const headers = await request.allHeaders()
        // WebKit does not expose its locale header through interception.
        headers['accept-language'] = 'en-US'
        if (
          url.pathname.startsWith('/components/') &&
          headers.origin === TEST_ORIGIN
        )
          delete headers.origin
        const response = await server.fetch(
          new Request(request.url(), { headers }),
          env,
        )
        await route.fulfill({
          status: response.status,
          headers: Object.fromEntries(response.headers),
          body: Buffer.from(await response.arrayBuffer()),
        })
      })
      await page.goto(TEST_ORIGIN + '/@alice/cited')
      const citation = page.locator('.citation-row')
      expect(
        await citation.getByRole('link', { name: '@bob' }).getAttribute('href'),
      ).toBe('/@bob')
      // Its cover, and not the title under that once more.
      const reply = citation.getByRole('link', { name: 'Reply' })
      expect(await reply.count()).toBe(1)
      expect(await reply.getAttribute('href')).toBe('/@bob/reply')
      const [cover, face] = await Promise.all(
        ['.deck-cover', '.cover-author'].map((part) =>
          citation.locator(part).boundingBox(),
        ),
      )
      expect(Math.abs(face!.x + face!.width / 2 - cover!.x)).toBeLessThan(1)
      expect(Math.abs(face!.y + face!.height / 2 - cover!.y)).toBeLessThan(1)
      expect(await citation.locator('.citation-line').textContent()).toContain(
        'Cites this person’s “Keynote”',
      )
      await page
        .locator('nav.profile-tabs a[href="/@alice/communities"]')
        .click()
      await page.waitForURL(TEST_ORIGIN + '/@alice/communities')
      const row = page.locator('.followed-communities .poster')
      expect(
        await row
          .getByRole('link', { name: 'Kanagawa.pm', exact: true })
          .getAttribute('href'),
      ).toBe('/@kanagawapm')
      expect(await row.locator('.admin-badge').textContent()).toBe('Admin')
      expect(await row.locator('.admin-badge').isVisible()).toBe(true)
      expect(await page.locator('main style').count()).toBe(0)
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width)
      const follow = row.locator('[data-login-prompt="follow-community"]')
      const fallback = await follow.getAttribute('href')
      expect(fallback).toBe('/login?to=%2F%40alice%2Fcommunities')
      await follow.click()
      if (javaScriptEnabled) {
        await page.getByRole('dialog', { name: 'Sign in to follow' }).waitFor()
      } else {
        await page.waitForURL(new URL(fallback!, TEST_ORIGIN).href)
        expect(await page.locator('main h1').isVisible()).toBe(true)
      }
    } finally {
      await page.close()
    }
  },
)
