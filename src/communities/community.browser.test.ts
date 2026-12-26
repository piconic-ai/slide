import { chromium, type Browser, type Page, type Route } from 'playwright'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
import { addExternalTalk } from './external-talk-store'
import {
  OWNER_ID,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import {
  resetCommunities,
  seedCommunity,
  seedTalkLink,
} from './test-communities'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env

const LONG = 'Supercalifragilisticexpialidocious_community_name_without_a_break'
let browser: Browser
let cookie = ''
beforeAll(async () => {
  await applyMigrations(db)
  await resetCommunities(db)
  cookie = await signIn(env)
  await seedCommunity(db, {
    id: 3,
    handle: 'kanagawapm',
    name: LONG.slice(0, 50),
    links: [
      'https://kanagawapm.connpass.com/',
      'https://a-very-long-host-name-for-the-community.example/',
    ],
  })
  // The first gathering exceeds both preview limits.
  for (let i = 0; i < 8; i++) {
    await seedPublic(db, `many-${i}`, 100 + i, `${LONG} ${i}`)
    await seedTalkLink(db, {
      deckId: `many-${i}`,
      url: 'https://kanagawapm.connpass.com/event/1/',
      title: 'Many',
    })
  }
  for (let index = 1; index <= 4; index++) {
    await addExternalTalk(db, {
      communityId: 3,
      meetingUrl: 'https://kanagawapm.connpass.com/event/1/',
      url: 'https://example.org/mixed/' + index,
      title: 'External mixed ' + index,
      presenter: '',
      addedBy: OWNER_ID,
      now: index,
      playerUrl: null,
    })
  }
  await seedPublic(db, 'single', 50, 'Single')
  await seedTalkLink(db, {
    deckId: 'single',
    url: 'https://kanagawapm.connpass.com/event/2/',
    title: 'Single',
  })
  browser = await chromium.launch()
})
afterAll(async () => {
  await browser?.close()
  await platform.dispose()
})

async function open(
  path: string,
  width: number,
  javaScriptEnabled = true,
  cover?: (route: Route) => Promise<void> | void,
  until: 'domcontentloaded' | 'load' | 'networkidle' = cover
    ? 'load'
    : 'networkidle',
): Promise<Page> {
  const page = await browser.newPage({
    javaScriptEnabled,
    viewport: { width, height: 900 },
    locale: 'ja-JP',
  })
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== TEST_ORIGIN) return route.abort()
    if (cover && /^\/covers\/.*external-talk\//.test(url.pathname))
      return cover(route)
    const { origin: _origin, ...headers } = await route.request().allHeaders()
    headers.cookie = cookie
    const method = route.request().method()
    if (method === 'POST') headers.origin = TEST_ORIGIN
    const response = await server.fetch(
      new Request(url, { method, headers, body: route.request().postData() }),
      env,
    )
    await route.fulfill({
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: Buffer.from(await response.arrayBuffer()),
    })
  })
  await page.goto(`${TEST_ORIGIN}${path}`, { waitUntil: until })
  return page
}

test('Given a reader without JavaScript, when navigating from the community list across all tabs, then links, the current tab and the community colors work with only the external stylesheet', async () => {
  const page = await open('/communities', 375, false)
  try {
    await page.locator('.community-grid a[href="/@kanagawapm"]').click()
    expect(await page.locator('style, [style]').count()).toBe(0)
    const logo = page.locator('.community-head .community-logo')
    expect(
      await logo.evaluate((el) => getComputedStyle(el).backgroundColor),
    ).not.toBe('rgba(0, 0, 0, 0)')
    const menu = page.locator('details.more-menu').first()
    await menu.locator('summary').click()
    expect(await menu.getAttribute('open')).not.toBeNull()
    expect(
      await menu.locator('summary').getAttribute('aria-expanded'),
    ).not.toBe('false')
    for (const suffix of ['slides', 'followers']) {
      await page
        .locator('.profile-tabs a[href="/@kanagawapm/' + suffix + '"]')
        .click()
      expect(
        await page
          .locator('.profile-tabs a[aria-current="page"]')
          .getAttribute('href'),
      ).toBe('/@kanagawapm/' + suffix)
      expect(await page.locator('link[data-service-stylesheet]').count()).toBe(
        1,
      )
      expect(await page.locator('style, [style]').count()).toBe(0)
    }
  } finally {
    await page.close()
  }
})

const overflow = (): number =>
  document.documentElement.scrollWidth - document.documentElement.clientWidth

test('F44-AC27: Given a published slide on a community page, When the mouse moves across its cover and leaves, Then the page preview appears and hides again', async () => {
  const page = await open('/@kanagawapm', 1280)
  try {
    const cover = page.locator('a.compact-slide[href="/@owner/single"]')
    const preview = cover.locator('[data-preview-image]')
    await page.route('**/covers/*/*.jpg', (route) =>
      route.fulfill({
        contentType: 'image/png',
        body: Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+kv7QAAAAASUVORK5CYII=',
          'base64',
        ),
      }),
    )
    await cover.scrollIntoViewIfNeeded()
    const bounds = (await cover.boundingBox())!
    expect(await preview.isHidden()).toBe(true)
    await page.mouse.move(bounds.x + bounds.width * 0.1, bounds.y + 10)
    await page.mouse.move(bounds.x + bounds.width * 0.9, bounds.y + 10)
    await expect
      .poll(() => preview.getAttribute('src'))
      .toMatch(/^\/covers\/[^/]+\/3\.jpg$/)
    await expect.poll(() => preview.isVisible()).toBe(true)
    await page.mouse.move(1, 1)
    await expect.poll(() => preview.isHidden()).toBe(true)
  } finally {
    await page.close()
  }
})

test.each([1280, 375])(
  'F30-AC41, F30-AC72: Given the community page and the page that makes one, When they settle at %ipx, Then nothing runs past the screen, and the link to the help is tall enough to press',
  async (width) => {
    for (const path of [
      '/@kanagawapm',
      '/@kanagawapm/slides',
      '/communities/new',
    ]) {
      const page = await open(path, width)
      expect(await page.evaluate(overflow), path).toBe(0)
      if (path === '/communities/new') {
        const box = await page
          .getByRole('link', { name: 'コミュニティについてくわしく(ヘルプ)' })
          .boundingBox()
        expect(box?.height).toBeGreaterThanOrEqual(44)
      }
      await page.close()
    }
  },
  30000,
)

test.each([1280, 375])(
  'F46-AC46: Given a mixed meeting at %ipx, When the community opens, Then native and external covers share a wrapping grid and the overflow link opens all slides',
  async (width) => {
    const page = await open('/@kanagawapm', width)
    const meeting = page
      .locator('.community-event')
      .filter({ has: page.getByRole('heading', { name: 'Many', exact: true }) })
    const cards = meeting.locator('ul.deck-grid > li.deck-card')
    expect(await meeting.getByRole('list').count()).toBe(1)
    expect(await cards.count()).toBe(9)
    expect(
      await cards
        .last()
        .getByRole('link', { name: 'External mixed 3', exact: true })
        .getAttribute('href'),
    ).toBe('/view/example.org/mixed/3')
    expect(
      await cards
        .locator('a.compact-slide')
        .evaluateAll((links) =>
          links.map((link) => link.getAttribute('href')?.startsWith('/@')),
        ),
    ).toEqual([true, true, true, true, true, true, false, false, false])
    const boxes = await cards.evaluateAll((items) =>
      items.map((item) => ({
        top: item.getBoundingClientRect().top,
        width: item.getBoundingClientRect().width,
      })),
    )
    expect(Math.abs(boxes[0].width - boxes[6].width)).toBeLessThan(1)
    expect(boxes[6].top).toBeGreaterThan(boxes[0].top)
    expect(await meeting.getByRole('heading').count()).toBe(1)
    expect(await page.evaluate(overflow)).toBe(0)
    await cards.last().getByRole('link', { name: 'External mixed 3' }).click()
    await page.waitForURL(TEST_ORIGIN + '/view/example.org/mixed/3')
    expect(await page.getByRole('heading', { level: 1 }).textContent()).toBe(
      'External mixed 3',
    )
    await page.goBack()
    await meeting.getByRole('link', { name: 'ほか 3 本' }).click()
    await page.waitForURL(TEST_ORIGIN + '/link/connpass.com/event/1')
    expect(await page.locator('.slide-list > li').count()).toBe(12)
    await page.close()
  },
)

const PICTURE =
  '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="270"/>'

test.each([
  ['/@kanagawapm', 3, 'rgb(235, 235, 235)', 'rgb(0, 0, 0)'],
  // In a list of the new look the face is white all the time (F45-AC53).
  ['/link/connpass.com/event/1', 4, 'rgb(255, 255, 255)', 'rgb(255, 255, 255)'],
] as const)(
  'F46-AC49, F46-AC52: Given external covers on %s, When their image is pending, fails or loads, Then the name shows only without an image',
  async (path, listed, waiting, face) => {
    let asked = 0
    // While no cover is answered, the page may never be loaded: now and then
    // Chromium waits for one, though it is asked for late.
    const wait = () => void asked++
    const pending = await open(path, 1280, true, wait, 'domcontentloaded')
    const link = (page: Page) =>
      page.getByRole('link', { name: 'External mixed 1', exact: true })
    await link(pending).scrollIntoViewIfNeeded()
    await expect.poll(() => asked).toBeGreaterThan(0)
    expect(
      await pending
        .locator('a[href^="/view/"] > .deck-cover[data-hold-name]')
        .count(),
    ).toBe(listed)
    expect(await link(pending).locator('.deck-cover-name').isVisible()).toBe(
      false,
    )
    // F46-AC52: a pulsing face stands in, not the black stage.
    expect(
      await link(pending)
        .locator('.deck-cover')
        .evaluate((el) => ({
          background: getComputedStyle(el).backgroundColor,
          pulse: getComputedStyle(el, '::before').animationName,
        })),
    ).toEqual({ background: waiting, pulse: 'cover-pulse' })
    await pending.close()

    // Without script a failed image cannot be seen, so the name is repeated in noscript.
    const noScript = await open(path, 1280, false, (route) =>
      route.fulfill({ status: 404, body: '' }),
    )
    expect(
      await link(noScript).locator('.deck-cover-name').last().isVisible(),
    ).toBe(true)
    await noScript.close()

    const failed = await open(path, 1280, true, (route) =>
      route.fulfill({ status: 404, body: '' }),
    )
    await link(failed).scrollIntoViewIfNeeded()
    await expect
      .poll(() => link(failed).locator('.deck-cover-name').isVisible())
      .toBe(true)
    expect(
      await link(failed)
        .locator('.deck-cover')
        .evaluate((el) => getComputedStyle(el).backgroundColor),
    ).toBe(face)
    await failed.close()

    const loaded = await open(path, 1280, true, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'image/svg+xml',
        body: PICTURE,
      }),
    )
    await link(loaded).scrollIntoViewIfNeeded()
    await expect
      .poll(() =>
        link(loaded)
          .locator('img[data-cover]')
          .evaluate((image: HTMLImageElement) => image.naturalWidth),
      )
      .toBeGreaterThan(0)
    expect(await link(loaded).locator('.deck-cover-name').isVisible()).toBe(
      false,
    )
    // F03-AC219: a loaded cover is marked, so the pulse stops behind a transparent image.
    await expect
      .poll(() =>
        link(loaded)
          .locator('.deck-cover')
          .evaluate((el) => ({
            loaded: el.hasAttribute('data-loaded'),
            background: getComputedStyle(el).backgroundColor,
            before: getComputedStyle(el, '::before').display,
          })),
      )
      .toEqual({ loaded: true, background: face, before: 'none' })
    await loaded.close()
  },
  30000,
)

test.each([
  [1280, 16],
  [375, 8],
])(
  'F30-AC23: Given a community with the default cover at %ipx, When it settles, Then two rows of %i whole squares show',
  async (width, across) => {
    const page = await open('/@kanagawapm', width)
    const cover = page.getByRole('img', {
      name: `${LONG.slice(0, 50)} のカバー画像`,
    })
    expect(await cover.count()).toBe(1)
    const boxes = await page.evaluate(() =>
      [...document.querySelectorAll('.cover-pattern > span')]
        .filter((element) => element.checkVisibility())
        .map((element) => element.getBoundingClientRect())
        .map((box) => ({
          top: Math.round(box.top),
          right: box.right,
          w: box.width,
          h: box.height,
        })),
    )
    expect(boxes).toHaveLength(across * 2)
    expect(new Set(boxes.map((box) => box.top)).size).toBe(2)
    for (const box of boxes) {
      expect(Math.abs(box.w - box.h)).toBeLessThan(1)
      expect(box.right).toBeLessThanOrEqual(width)
    }
    await page.close()
  },
  20000,
)

test('F46-AC51 F46-AC17 F46-AC21: Given a 375px screen, When a reader opens an external row and an admin opens the add form, Then the confirmation and form fit the screen', async () => {
  const path = '/communities/3/external-talks/new'
  const url = 'https://docs.example/a'
  const title = 'x'.repeat(100)
  const res = await server.fetch(
    new Request(TEST_ORIGIN + path, {
      method: 'POST',
      headers: { Cookie: cookie, Origin: TEST_ORIGIN },
      body: new URLSearchParams({
        meetingUrl: 'https://kanagawapm.connpass.com/event/8/',
        url,
        title,
        presenter: LONG.slice(0, 50),
      }),
    }),
    env,
  )
  expect(res.status).toBe(303)
  const page = await open('/@kanagawapm', 375)
  const row = page.getByRole('link', { name: new RegExp(title) })
  expect(await row.count()).toBe(1)
  expect(await row.getAttribute('href')).toBe('/view/docs.example/a')
  expect(await page.evaluate(overflow)).toBe(0)
  await row.click()
  await page.waitForURL(TEST_ORIGIN + '/view/docs.example/a')
  expect(await page.getByRole('heading', { level: 1 }).textContent()).toBe(
    title,
  )
  await page.goto(TEST_ORIGIN + '/@kanagawapm')
  const card = page.getByRole('listitem').filter({ has: row })
  await card.getByLabel('そのほかの操作').click()
  const source = card.getByRole('link', { name: 'docs.example ↗' })
  expect(await source.getAttribute('rel')).toBe('noopener nofollow ugc')
  await source.click()
  expect(
    await page.getByRole('dialog').getByRole('link').getAttribute('href'),
  ).toBe(url)
  expect(await page.evaluate(overflow)).toBe(0)
  await page.goto(TEST_ORIGIN + '/@kanagawapm')
  const addToExternalOnly = page
    .locator('.community-event', { has: row })
    .getByRole('link', { name: 'スライドを足す' })
  expect(
    (await addToExternalOnly.boundingBox())?.height,
  ).toBeGreaterThanOrEqual(44)
  await addToExternalOnly.click()
  expect(await page.getByLabel('回の URL').inputValue()).toBe(
    'https://kanagawapm.connpass.com/event/8/',
  )
  await page.goto(TEST_ORIGIN + path)
  expect(await page.getByRole('textbox').count()).toBeGreaterThan(0)
  expect(await page.evaluate(overflow)).toBe(0)
  await page.close()
})

test('F46-AC14: Given the add and edit forms, When the slide URL changes, Then the admin can enter a Speaker Deck URL without being asked for embed code', async () => {
  const speakerDeck = 'https://speakerdeck.com/author/talk'
  const added = await addExternalTalk(db, {
    meetingUrl: 'https://kanagawapm.connpass.com/event/2/',
    url: speakerDeck,
    title: 'Form example',
    presenter: '',
    communityId: 3,
    playerUrl: null,
    addedBy: OWNER_ID,
    now: 1,
  })
  if (added.kind !== 'added') throw new Error(added.kind)
  const add = '/communities/3/external-talks/new'
  const edit = `/communities/3/external-talks/${added.id}/edit`

  for (const path of [add, edit]) {
    const page = await open(path, 375)
    const url = page.getByLabel('スライドの URL')
    expect(await url.inputValue()).toBe(path === add ? '' : speakerDeck)
    await url.fill(speakerDeck + '-updated')
    expect(await page.getByLabel(/埋め込みコード/).count()).toBe(0)
    await page.close()
  }
})

test('F46-AC36: Given a listed gathering with no external slides, When an admin adds its first one, Then the form preselects the gathering and returns to the community', async () => {
  const page = await open('/@kanagawapm', 375)
  const gathering = page.locator('.community-event', {
    has: page.getByRole('heading', { name: 'Single', exact: true }),
  })
  expect(await gathering.getByRole('heading').count()).toBe(1)
  const unlisted = page.getByRole('link', {
    name: '一覧にない回にスライドを足す',
  })
  expect((await unlisted.boundingBox())?.height).toBeGreaterThanOrEqual(44)
  // The router shows the next page a moment before it changes the address,
  // so each move is complete only when the address is the new page's.
  const form = TEST_ORIGIN + '/communities/3/external-talks/new?'
  await unlisted.click()
  await page.waitForURL((url) => url.href.startsWith(form))
  expect(await page.getByLabel('回の URL').inputValue()).toBe('')
  await page.goBack()
  await page.waitForURL(TEST_ORIGIN + '/@kanagawapm')
  await gathering.getByRole('link', { name: 'スライドを足す' }).click()
  await page.waitForURL(
    (url) => url.href.startsWith(form) && url.searchParams.has('meetingUrl'),
  )
  const meetingUrl = await page.getByLabel('回の URL').inputValue()
  expect(meetingUrl).toBe('https://kanagawapm.connpass.com/event/2/')
  expect(await page.evaluate(overflow)).toBe(0)

  const res = await server.fetch(
    new Request(page.url(), {
      method: 'POST',
      headers: { Cookie: cookie, Origin: TEST_ORIGIN },
      body: new URLSearchParams({
        meetingUrl,
        url: 'https://docs.example/first',
        title: 'First external slide',
      }),
    }),
    env,
  )
  expect(res.status).toBe(303)
  expect(res.headers.get('location')).toBe('/@kanagawapm')
  await page.goto(TEST_ORIGIN + '/@kanagawapm')
  expect(
    await gathering.getByRole('link', { name: 'First external slide' }).count(),
  ).toBe(1)
  await page.close()
})

test('F46-AC41: Given the form for an external slide, When an editor types a slide hosted here and then an external URL, Then the hosted slide is named and the external fields come back with what was typed', async () => {
  const page = await open('/communities/3/external-talks/new', 375)
  const input = page.getByLabel('スライドの URL')
  const title = page.getByLabel('題名')
  const preview = page.locator('[data-local-slide-preview]')
  await title.fill('External title')
  await input.fill(TEST_ORIGIN + '/@owner/single?from=card#page')
  await expect.poll(() => preview.textContent()).toBe('Single · @owner')
  await expect.poll(() => title.isDisabled()).toBe(true)
  await input.fill('https://example.org/external')
  await expect.poll(() => title.isEnabled()).toBe(true)
  await expect.poll(() => title.inputValue()).toBe('External title')
  await expect.poll(() => preview.textContent()).toBe('')
  await page.close()
}, 20000)

test('F46-AC41: Given a resolved service slide, When the gathering fails validation, Then the form keeps the title without another lookup', async () => {
  const page = await open('/communities/3/external-talks/new', 375)
  const requests: string[] = []
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.endsWith('/new/preview'))
      requests.push(request.url())
  })
  const slide = TEST_ORIGIN + '/@owner/single'
  const url = page.getByLabel('スライドの URL')
  const preview = page.locator('[data-local-slide-preview]')
  await url.fill(slide)
  await expect.poll(() => preview.textContent()).toBe('Single · @owner')
  await page.getByLabel('回の URL').fill('https://unrelated.example/event/123/')
  const posted = page.waitForResponse(
    (response) => response.request().method() === 'POST',
  )
  await page.locator('main button[type=submit]').click()
  expect((await posted).status()).toBe(400)
  await page.waitForLoadState('networkidle')
  expect(await url.inputValue()).toBe(slide)
  expect(await preview.textContent()).toBe('Single · @owner')
  expect(requests).toHaveLength(1)
  await page.close()
}, 20000)
