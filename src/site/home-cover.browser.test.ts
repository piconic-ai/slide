import { FLAT_SHOT_BYTES } from '../covers/shot'
import { openTestBrowser } from '../test-open-browser'
import { afterAll, beforeAll, expect, test } from 'vitest'
import type { Browser, Locator } from 'playwright'
import { drizzle } from 'drizzle-orm/d1'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { eq, inArray } from 'drizzle-orm'
import { decks, deployments, uploadFiles } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  resetTables,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'

// The page is public/index.html from `pnpm build`; CI builds before testing.
const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB

// A red 2×1 PNG.
const IMAGE = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC',
  'base64',
)

/**
 * The browser binding is a stand-in that answers with a fixed image or
 * fails: a real browser drawing a deck is checked after a deploy.
 */
let shotFails = false
/** While set, an image under /covers/ is answered only once it resolves. */
let holdCovers: Promise<void> | null = null
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
  BROWSER: {
    shoot: async () =>
      shotFails
        ? new Response('{}', { status: 500 })
        : new Response(Buffer.concat([IMAGE, Buffer.alloc(FLAT_SHOT_BYTES)]), {
            headers: { 'Content-Type': 'image/jpeg' },
          }),
  },
} as unknown as Env

// Would run if the top page framed the deck.
const DECK = `<!doctype html><title>Talk</title>
  <script>top.location = 'https://elsewhere.example/'</script>`

async function putFile(
  deployment: string,
  id: string,
  path: string,
  mediaType: string,
  body: string | Buffer,
) {
  const bytes = Buffer.from(body)
  const key = `${deployment}/${id}/lease`
  await platform.env.UPLOADS.put(key, bytes)
  await drizzle(db)
    .insert(uploadFiles)
    .values({
      deployment_id: deployment,
      id,
      path,
      size: bytes.length,
      sha256: Buffer.from(
        await crypto.subtle.digest('SHA-256', bytes),
      ).toString('hex'),
      media_type: mediaType,
      object_key: key,
    })
}

let browser: Browser
beforeAll(async () => {
  await applyMigrations(db)
  await resetTables(db)
  // Signing in records the handle "owner".
  await signIn(env)
  // The newer deck names no cover; the older one names a file of its own.
  const talk = await seedPublic(db, 'talk', 100, 'Talk')
  await putFile(talk, '0', 'index.html', 'text/html; charset=utf-8', DECK)
  const pictured = await seedPublic(db, 'pictured', 50, 'Pictured')
  await putFile(pictured, '0', 'index.html', 'text/html; charset=utf-8', DECK)
  await putFile(pictured, '1', 'cover.png', 'image/png', IMAGE)
  await drizzle(db)
    .update(deployments)
    .set({ cover_path: 'cover.png' })
    .where(eq(deployments.id, pictured))
  browser = await openTestBrowser()
})
afterAll(async () => {
  await browser?.close()
  await platform.dispose()
})

/** The top page, with the requests it makes answered by the Worker. */
async function openTopPage(
  javaScriptEnabled = true,
  hold?: {
    discover?: Promise<void>
    slides?: Promise<void>
    account?: Promise<void>
  },
) {
  const page = await browser.newPage({ javaScriptEnabled })
  const errors: string[] = []
  const asked: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error')
      errors.push(`${message.text()} ${message.location().url}`)
  })
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    const served =
      url.origin === TEST_ORIGIN || url.hostname.endsWith('.content.example')
    if (!served) return route.abort()
    asked.push(`${url.hostname}${url.pathname}`)
    if (hold && url.pathname === '/api/home/discover') await hold.discover
    if (
      hold?.account &&
      /\/components\/AccountMenu\.tsx-[^/]+\.js$/.test(url.pathname)
    )
      await hold.account
    if (hold?.slides && url.pathname === '/api/public/slides') {
      await hold.slides
      return route.fulfill({ status: 503, body: '{}' })
    }
    // The carousel's faces are not what this test looks at; a face the
    // service cannot fetch from Gravatar here would log a console error.
    if (url.pathname.startsWith('/avatars/'))
      return route.fulfill({
        status: 200,
        contentType: 'image/png',
        body: IMAGE,
      })
    if (url.pathname.startsWith('/covers/')) await holdCovers
    // Miniflare's local proxy refuses an Origin outside its own hostnames.
    const { origin: _origin, ...headers } = await route.request().allHeaders()
    const response = await server.fetch(new Request(url, { headers }), env)
    await route.fulfill({
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: Buffer.from(await response.arrayBuffer()),
    })
  })
  await page.goto(`${TEST_ORIGIN}/`, {
    waitUntil: hold?.account ? 'commit' : 'domcontentloaded',
  })
  return { page, errors, asked }
}

// Other browser tests run at the same time.
const SETTLE = { timeout: 10000 }

const drawnWidth = (image: Locator) =>
  image.evaluate((img: HTMLImageElement) => img.naturalWidth)

async function expectDrawnCover(cover: Locator, name: string, path: RegExp) {
  const image = cover.locator('img[data-cover]')
  await expect.poll(() => drawnWidth(image), SETTLE).toBe(2)
  const src = await image.evaluate((img: HTMLImageElement) => img.src)
  expect(new URL(src).pathname).toMatch(path)
  expect(await image.isVisible()).toBe(true)
  expect(await cover.locator('.deck-cover-name').textContent()).toBe(name)
  const [box, drawn] = await Promise.all([
    cover.boundingBox(),
    image.boundingBox(),
  ])
  expect(Math.round(drawn?.width ?? 0)).toBe(Math.round(box?.width ?? -1))
  expect(Math.round(drawn?.height ?? 0)).toBe(Math.round(box?.height ?? -1))
}

test('F44-AC35: Given two public decks and JavaScript disabled, When a reader opens the home page, Then both cards and their authors are visible and Enter opens the viewer', async () => {
  const { page, asked } = await openTopPage(false)
  try {
    const tabs = page.getByRole('tablist', { includeHidden: true })
    expect(await tabs.count()).toBe(1)
    await expect.poll(() => tabs.isVisible(), SETTLE).toBe(false)
    const panel = page.locator('#home-tab-all-panel')
    const cards = panel.locator('.timeline-card')
    expect(await cards.count()).toBe(2)
    expect(await cards.first().isVisible()).toBe(true)
    expect(await cards.last().isVisible()).toBe(true)
    expect(await panel.locator('img[data-cover][loading=eager]').count()).toBe(
      2,
    )
    const cover = cards.first().locator('a').first()
    const href = await cover.getAttribute('href')
    expect(
      await cards.first().locator('a[href="/@owner"]').count(),
    ).toBeGreaterThan(0)
    await cover.focus()
    await cover.press('Enter')
    expect(new URL(page.url()).pathname).toBe(href)
    expect(asked.some((path) => path.includes('/api/public/slides'))).toBe(
      false,
    )
  } finally {
    await page.close()
  }
})

test('F44-AC35, F44-AC36: Given twelve initial cards, When discovery is delayed and the request for what follows fails, Then every cover remains visible and clickable', async () => {
  // Ten older decks fill the first HTML with the two of this file.
  const older = Array.from({ length: 10 }, (_, index) => `older-${index}`)
  for (const [index, id] of older.entries())
    await seedPublic(db, id, 10 + index, `Older ${index}`)
  let discoverArrives = () => {}
  let slidesFail = () => {}
  const discover = new Promise<void>((resolve) => {
    discoverArrives = resolve
  })
  const slides = new Promise<void>((resolve) => {
    slidesFail = resolve
  })
  const { page, asked } = await openTopPage(true, { discover, slides })
  try {
    const cards = page.locator('#home-tab-all-panel a.compact-slide')
    await expect
      .poll(() => asked.some((path) => path.endsWith('/api/home/discover')))
      .toBe(true)
    await expect
      .poll(() => asked.some((path) => path.endsWith('/api/public/slides')))
      .toBe(true)
    const names = () =>
      cards.evaluateAll((nodes) =>
        nodes.map((node) => node.getAttribute('aria-label')),
      )
    expect(await names()).toEqual([
      'Talk',
      'Pictured',
      ...older.map((_, index) => `Older ${9 - index}`),
    ])
    expect(await cards.first().isVisible()).toBe(true)
    const replies = Promise.all([
      page.waitForResponse('**/api/home/discover'),
      page.waitForResponse('**/api/public/slides?**'),
    ])
    slidesFail()
    discoverArrives()
    expect((await replies).map((response) => response.status())).toEqual([
      200, 503,
    ])
    expect(await names()).toHaveLength(12)
    await cards.nth(1).click()
    await page.waitForURL(`${TEST_ORIGIN}/@owner/pictured`)
  } finally {
    slidesFail()
    discoverArrives()
    await page.close()
    await drizzle(db)
      .update(decks)
      .set({ public_deployment_id: null })
      .where(inArray(decks.id, older))
  }
})

test('F03-AC10: Given a cover that cannot be read, When the top page opens, Then the face with the deck’s name shows, no broken image does, and the card still links to its viewer', async () => {
  shotFails = true
  const { page } = await openTopPage()

  const card = page.locator('.timeline-list .timeline-card').first()
  const face = card.locator('.deck-cover-name')
  // The list replaces its placeholders, then the image fails and is hidden.
  await expect.poll(() => face.textContent(), SETTLE).toBe('Talk')
  const image = card.locator('.card-cover img[data-cover]')
  await expect.poll(() => image.isHidden(), SETTLE).toBe(true)
  expect(await face.isVisible()).toBe(true)
  // The face is white on the stage colour, centred in the cover.
  expect(
    await face.evaluate((node) => {
      const style = getComputedStyle(node)
      return [style.color, style.fontSize, style.fontWeight, style.textAlign]
    }),
  ).toEqual(['rgb(255, 255, 255)', '13px', '700', 'center'])
  await card.locator('a.compact-slide').click()
  await page.waitForURL(`${TEST_ORIGIN}/@owner/talk`)
  await page.unrouteAll({ behavior: 'ignoreErrors' })
  await page.close()
}, 20000)

test('Given a cover fails before hydration, the title remains and the same image can display a later valid source', async () => {
  shotFails = true
  const ready = Promise.withResolvers<void>()
  const { page } = await openTopPage(true, { account: ready.promise })
  try {
    await page.locator('[data-cover-fallbacks]').waitFor({ state: 'attached' })
    const card = page.locator('a.card-cover[href="/@owner/talk"]').first()
    const image = card.locator('img[data-cover]')
    await image.scrollIntoViewIfNeeded()
    await expect
      .poll(
        () =>
          image.evaluate(
            (img: HTMLImageElement) =>
              img.complete && img.naturalWidth === 0 && !img.hidden,
          ),
        SETTLE,
      )
      .toBe(true)
    ready.resolve()
    await expect.poll(() => image.isHidden(), SETTLE).toBe(true)
    expect(await card.locator('.deck-cover-name').textContent()).toBe('Talk')
    await image.evaluate((img: HTMLImageElement) => {
      img.loading = 'eager'
      img.src = '/avatars/recovered'
    })
    await expect.poll(() => drawnWidth(image), SETTLE).toBe(2)
    expect(await image.isVisible()).toBe(true)
  } finally {
    ready.resolve()
    await page.unrouteAll({ behavior: 'ignoreErrors' })
    await page.close()
  }
}, 20_000)

test('F03-AC42, F03-AC48, F03-AC177, F03-AC219: Given a generated cover still on its way and a supplied cover, When both images load, Then they fill their covers, the card keeps its size, and each card’s link opens its viewer through its cover, F44-AC27', async () => {
  shotFails = false
  let arrive = () => {}
  holdCovers = new Promise<void>((resolve) => (arrive = resolve))
  try {
    const { page, errors, asked } = await openTopPage()

    const card = page.locator('.timeline-list .timeline-card').first()
    const cover = card.locator('.deck-cover')
    const face = card.locator('.deck-cover-name')
    await expect.poll(() => face.textContent(), SETTLE).toBe('Talk')
    const image = cover.locator('img[data-cover]')
    // Waiting: the pale pulsing face shows, not the name on the black stage.
    expect(await face.isVisible()).toBe(false)
    expect(await drawnWidth(image)).toBe(0)
    const waiting = await cover.evaluate((el) => ({
      held: el.hasAttribute('data-hold-name'),
      background: getComputedStyle(el).backgroundColor,
      pulse: getComputedStyle(el, '::before').animationName,
    }))
    expect(waiting).toEqual({
      held: true,
      background: 'rgb(247, 247, 245)',
      pulse: 'cover-pulse',
    })
    const before = await card.boundingBox()

    arrive()
    await expectDrawnCover(cover, 'Talk', /^\/covers\/[0-9a-f-]{36}\.jpg$/)
    expect(before).not.toBeNull()
    expect(await card.boundingBox()).toEqual(before)
    // A faint line over the cover marks a white slide on the white page.
    const line = await cover.evaluate((el) => {
      const style = getComputedStyle(el, '::after')
      return { shadow: style.boxShadow, events: style.pointerEvents }
    })
    expect(line.shadow).toContain('inset')
    expect(line.shadow).toMatch(/rgba\(0, 0, 0, 0\.0[78]\d*\)/)
    expect(line.shadow).toMatch(/0px 0px 0px 1px/)
    expect(line.events).toBe('none')

    const pictured = page
      .locator('.timeline-list .timeline-card')
      .nth(1)
      .locator('.deck-cover')
    await expectDrawnCover(pictured, 'Pictured', /^\/cover\.png$/)
    expect(await page.locator('iframe').count()).toBe(0)
    expect(asked.filter((path) => path.endsWith('.content.example/'))).toEqual(
      [],
    )
    expect(errors).toEqual([])

    await card.locator('a.compact-slide').click()
    await page.waitForURL(`${TEST_ORIGIN}/@owner/talk`)
    await page.goBack()
    await expect
      .poll(() => drawnWidth(pictured.locator('img[data-cover]')), SETTLE)
      .toBe(2)
    await page
      .locator('.timeline-list .timeline-card')
      .nth(1)
      .locator('a.compact-slide')
      .click()
    await page.waitForURL(`${TEST_ORIGIN}/@owner/pictured`)
    await page.unrouteAll({ behavior: 'ignoreErrors' })
    await page.close()
  } finally {
    arrive()
    holdCovers = null
  }
}, 20000)

test('F44-AC11: Given decks with covers, When the top page draws their cards, Then each card holds two images, its cover and the author’s face, and shows no mark that does not apply', async () => {
  shotFails = false
  const { page, errors } = await openTopPage()

  const cards = page.locator('.timeline-list .timeline-card')
  await expect
    .poll(() => cards.first().locator('.deck-cover-name').textContent(), SETTLE)
    .toBe('Talk')
  for (const [index, name] of ['Talk', 'Pictured'].entries()) {
    const card = cards.nth(index)
    await expect
      .poll(() => drawnWidth(card.locator('.deck-cover [data-cover]')), SETTLE)
      .toBe(2)
    expect(await card.locator('.deck-cover-name').textContent()).toBe(name)
    // The images of a card, by the element each stands in.
    expect(
      await card
        .locator('img[data-cover]')
        .evaluateAll((images) =>
          images.map((image) => image.parentElement?.className),
        ),
    ).toEqual(['deck-cover', 'card-author-face'])
    // Nobody is followed and nothing cites these decks.
    expect(await card.locator('.source-label').isHidden()).toBe(true)
    expect(await card.locator('.card-cited').isHidden()).toBe(true)
    expect(await card.locator('.card-meta').innerText()).toBe('O\n@owner')
  }
  expect(errors).toEqual([])
  await page.unrouteAll({ behavior: 'ignoreErrors' })
  await page.close()
}, 20000)

test('F44-AC35: Given one or no public deck and JavaScript disabled, When a reader opens the page, Then only the visible cover is linked and the last unpublication removes it', async () => {
  const orm = drizzle(db)
  const original = await orm
    .select({ id: decks.id, version: decks.public_deployment_id })
    .from(decks)
  try {
    for (const id of ['talk', 'pictured']) {
      await orm
        .update(decks)
        .set({ public_deployment_id: null })
        .where(eq(decks.id, id))
      const { page } = await openTopPage(false)
      try {
        const covers = page.locator('#home-tab-all-panel a.compact-slide')
        if (id === 'talk') {
          expect(await covers.count()).toBe(1)
          await covers.click()
          await page.waitForURL(`${TEST_ORIGIN}/@owner/pictured`)
        } else {
          expect(await covers.count()).toBe(0)
          expect(
            await page
              .getByText('公開されたスライドは、まだありません。')
              .isVisible(),
          ).toBe(true)
          // The way back to "all" belongs to "following" only.
          expect(
            await page
              .locator('#home-tab-all-panel .home-timeline-note button')
              .isVisible(),
          ).toBe(false)
        }
      } finally {
        await page.close()
      }
    }
  } finally {
    for (const row of original)
      await orm
        .update(decks)
        .set({ public_deployment_id: row.version })
        .where(eq(decks.id, row.id))
  }
})
