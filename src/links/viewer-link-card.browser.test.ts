import { readFile } from 'node:fs/promises'
import { chromium, type Browser } from 'playwright'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { seedCommunity, seedTalkLink } from '../communities/test-communities'
import { applyMigrations } from '../db/test-migrations'
import {
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)

// Words with no place to break, as titles and names sometimes are.
const LONG_TITLE =
  'Supercalifragilisticexpialidocious_and_a_very_long_unbroken_talk_title_x'
const LONG_NAME = 'Community_name_without_any_break_0123456789'

let browser: Browser
beforeAll(async () => {
  await applyMigrations(platform.env.DB)
  await signIn(env)
  await seedPublic(platform.env.DB, 'talk', 100, 'Talk')
  await seedCommunity(platform.env.DB, {
    id: 77,
    handle: 'readers',
    name: LONG_NAME,
    links: ['https://group.connpass.com/'],
  })
  await seedTalkLink(platform.env.DB, {
    deckId: 'talk',
    kind: 'article',
    url: 'https://group.connpass.com/notes',
    title: LONG_TITLE,
  })
  browser = await chromium.launch()
})
afterAll(async () => {
  await browser?.close()
  await platform.dispose()
})

/** A page whose requests the app answers. */
async function open(path: string, width: number) {
  const page = await browser.newPage({
    locale: 'ja-JP',
    viewport: { width, height: 800 },
  })
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== TEST_ORIGIN)
      return route.fulfill({ contentType: 'text/html', body: 'intercepted' })
    if (url.pathname === '/share.js')
      return route.fulfill({
        contentType: 'text/javascript',
        body: await readFile('public/share.js'),
      })
    const { origin: _origin, ...headers } = await route.request().allHeaders()
    const response = await server.fetch(new Request(url, { headers }), env)
    await route.fulfill({
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: Buffer.from(await response.arrayBuffer()),
    })
  })
  await page.goto(`${TEST_ORIGIN}${path}`)
  return page
}

test.each([375, 1280])(
  'F45-AC48: Given a community card with an unbreakable community name and title, When the viewer opens at %ipx, Then the card stays inside the page and both lines end in an ellipsis',
  async (width) => {
    const page = await open('/@owner/talk', width)
    const card = page.locator('a.related-link-card')
    await card.waitFor()
    const measured = await page.evaluate(() => {
      const root = document.documentElement
      const box = document.querySelector('a.related-link-card')!
      const rect = box.getBoundingClientRect()
      const lines = [...box.querySelectorAll('.related-link-card-text > *')]
      return {
        pageOverflows: root.scrollWidth > root.clientWidth,
        right: rect.right,
        viewport: root.clientWidth,
        logo: box.querySelector('.community-logo')!.getBoundingClientRect()
          .width,
        lineCount: lines.length,
        clipped: lines.map((line) => line.scrollWidth > line.clientWidth),
        oneLine: lines.map((line) => line.getBoundingClientRect().height < 30),
        ellipsis: lines.map((line) => {
          const style = getComputedStyle(line)
          return [style.overflowX, style.textOverflow, style.whiteSpace]
        }),
      }
    })
    expect(measured.pageOverflows).toBe(false)
    expect(measured.right).toBeLessThanOrEqual(measured.viewport)
    expect(measured.logo).toBe(48)
    expect(measured.lineCount).toBe(2)
    expect(measured.clipped).toEqual([true, true])
    expect(measured.oneLine).toEqual([true, true])
    expect(measured.ellipsis).toEqual([
      ['hidden', 'ellipsis', 'nowrap'],
      ['hidden', 'ellipsis', 'nowrap'],
    ])
    await page.close()
  },
)
