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

test('Given a reader without JavaScript, when navigating from the community list across all tabs, then links, the current tab and the logo work with only the external stylesheet', async () => {
  const page = await open('/communities', 375, false)
  try {
    await page.locator('.community-names a[href="/@kanagawapm"]').click()
    expect(await page.locator('style, [style]').count()).toBe(0)
    const logo = page.locator('.community-head .community-logo')
    expect(
      await logo.evaluate((el) => getComputedStyle(el).backgroundColor),
    ).not.toBe('rgba(0, 0, 0, 0)')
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

test('F30-AC104: Given two links refused for different reasons, When the first is taken away and others are added and written, Then the page stays, the reason goes with its own link, a new field is ready to be written in, and what is in sight is what is sent', async () => {
  const page = await open('/communities/new', 375)
  try {
    const field = (n: number) =>
      page.getByRole('textbox', { name: `紐づけ用リンク ${n}`, exact: true })
    const links = page.locator('input[name="link"]:visible')
    const add = page.getByRole('button', { name: 'リンクを足す' })
    const away = (n: number) =>
      page.getByRole('button', { name: `紐づけ用リンク ${n} を外す` })
    const posted = async () => {
      const request = page.waitForRequest((sent) => sent.method() === 'POST')
      await page.getByRole('textbox', { name: '名前' }).press('Enter')
      return new URLSearchParams((await request).postData() ?? '')
    }
    await page.getByRole('textbox', { name: 'ハンドル' }).fill('third')
    await page.getByRole('textbox', { name: '名前' }).fill('Third')
    await field(1).fill('https://first.connpass.com/event/1/')
    await add.click()
    await page.keyboard.type('https://github.com/second')
    await posted()
    await page.locator('#community-link-1-error').waitFor()

    await page.evaluate(() => (document.documentElement.dataset.stays = ''))
    await away(1).click()
    expect(await field(1).inputValue()).toBe('https://github.com/second')
    expect(
      await page.locator('.community-links .field-error').innerText(),
    ).toMatch(/^GitHub は、リポジトリの URL/)
    await field(1).fill('https://second.connpass.com/')
    await add.click()
    await page.keyboard.type('https://third.connpass.com/')
    // As many as there may be, and one less again.
    while (await add.isVisible()) await add.click()
    expect(await links.count()).toBe(10)
    await away(10).click()
    expect([await links.count(), await add.isVisible()]).toEqual([9, true])
    expect(
      await page.evaluate(() => 'stays' in document.documentElement.dataset),
    ).toBe(true)
    expect((await posted()).getAll('link')).toEqual([
      'https://second.connpass.com/',
      'https://third.connpass.com/',
      ...Array.from({ length: 7 }, () => ''),
    ])
  } finally {
    await page.close()
  }
})

test('F30-AC105: Given the editing page, When an admin writes in one line, takes a link away in another and goes on to a third, Then both say that they are not saved, no admin is added before that, giving up brings the links back as they were, and a moderator is appointed without loading the page', async () => {
  await signIn(env, 'haru', { id: '20', name: '春' })
  const page = await open('/@kanagawapm/edit', 375)
  try {
    const line = (id: string) => page.locator('#' + id)
    const says = (id: string) =>
      line(id).locator(':scope > summary .edit-item-value').innerText()
    const opened = (id: string) => line(id).locator(':scope > summary').click()
    const sent: string[] = []
    page.on('request', (request) => {
      if (request.method() === 'POST')
        sent.push(new URL(request.url()).pathname)
    })
    const gathers = 'kanagawapm.connpass.com、a-very-long-host-name'
    await line('name').locator('[data-give-up]:not([hidden])').waitFor({
      state: 'attached',
    })
    await opened('name')
    await page.keyboard.press('End')
    await page.keyboard.type('!')
    await opened('gathering')
    expect(await line('name').getAttribute('open')).toBeNull()
    await page.getByRole('button', { name: '紐づけ用リンク 2 を外す' }).click()
    await opened('admins')
    expect([await says('name'), await says('gathering')]).toEqual([
      '保存していません',
      '保存していません',
    ])
    await page.getByLabel('管理者を足す(ハンドル)').fill('haru')
    await page.getByRole('button', { name: '足す', exact: true }).click()
    const told = page.locator('[data-not-saved]:visible')
    expect(await told.innerText()).toBe(
      'まだ保存していません。先に、保存するか、やめてください。',
    )
    expect(sent).toEqual([])

    await opened('gathering')
    const add = page.getByRole('button', { name: 'リンクを足す' })
    await add.click()
    await add.click()
    await page.getByRole('button', { name: 'やめる' }).click()
    expect(await says('gathering')).toContain(gathers)
    await opened('gathering')
    expect(
      await page
        .locator('input[name="link"]:visible')
        .evaluateAll((all) =>
          all.map((one) => (one as HTMLInputElement).value),
        ),
    ).toEqual([
      'https://kanagawapm.connpass.com/',
      'https://a-very-long-host-name-for-the-community.example/',
    ])

    // This loads no page, so what is typed elsewhere stays, and holds nothing up.
    await page.evaluate(() => (document.documentElement.dataset.stays = ''))
    await opened('moderators')
    await page.getByRole('combobox').fill('haru')
    await page.getByRole('option').click()
    await page.getByRole('button', { name: '任命する' }).click()
    await line('moderators').getByText('モデレーターに任命しました。').waitFor()
    await opened('moderators')
    expect([await says('moderators'), await says('name')]).toEqual([
      '春',
      '保存していません',
    ])
    expect(sent).toEqual(['/communities/3/moderators'])
    expect(
      await page.evaluate(() => 'stays' in document.documentElement.dataset),
    ).toBe(true)
  } finally {
    await page.close()
  }
})

const overflow = (): number =>
  document.documentElement.scrollWidth - document.documentElement.clientWidth

test('F44-AC27: Given a published slide on a community page, When the mouse moves across its cover and leaves, Then the page preview appears and hides again', async () => {
  const page = await open('/@kanagawapm/slides', 1280)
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
  'F30-AC41, F30-AC72, F30-AC99: Given the pages of a community with a long name, the list of all and the page that makes one, When they settle at %ipx, Then nothing runs past the screen, and the link to the help is tall enough to press',
  async (width) => {
    for (const path of [
      '/@kanagawapm',
      '/@kanagawapm/slides',
      '/communities',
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
  'F30-AC97 F30-AC98 F46-AC54: Given a community with a long name at %ipx, When its page opens, Then no gathering has a larger name, each has the slides kept here before the others, and its name and its covers lead on',
  async (width) => {
    const page = await open('/@kanagawapm', width)
    const size = (selector: string) =>
      page
        .locator(selector)
        .evaluateAll((names) =>
          names.map((name) => parseFloat(getComputedStyle(name).fontSize)),
        )
    const [own] = await size('h1.poster-name > *')
    const names = await size('.posters .poster-name > *')
    expect(names).toHaveLength(2)
    expect(Math.max(...names)).toBeLessThan(own!)

    const many = page
      .locator('.poster')
      .filter({ has: page.getByRole('heading', { name: 'Many', exact: true }) })
    const covers = many.locator('a.slide')
    const slides = await covers.evaluateAll((links) =>
      links.map((link) => link.getAttribute('href')),
    )
    expect(slides).toHaveLength(12)
    expect(slides.map((href) => href?.startsWith('/@'))).toEqual(
      Array.from({ length: 12 }, (_, n) => n < 8),
    )
    await covers.last().click()
    await page.waitForURL(TEST_ORIGIN + '/view/example.org/mixed/4')
    expect(await page.getByRole('heading', { level: 1 }).textContent()).toBe(
      'External mixed 4',
    )
    await page.goBack()
    await many.getByRole('link', { name: 'Many', exact: true }).click()
    await page.waitForURL(TEST_ORIGIN + '/link/connpass.com/event/1')
    expect(await page.locator('.slide-list > li').count()).toBe(12)
    await page.close()
  },
)

const PICTURE =
  '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="270"/>'

test.each([
  // In a list of the new look the face is white all the time (F45-AC53).
  ['/link/connpass.com/event/1', 4, 'rgb(255, 255, 255)', 'rgb(255, 255, 255)'],
] as const)(
  'F46-AC49, F46-AC60, F03-AC292: Given external covers on %s, When their image is pending, fails or loads, Then the name shows only without an image, and the mark of the service only while it is awaited',
  async (path, listed, waiting, rest) => {
    let asked = 0
    const picture = {
      status: 200,
      contentType: 'image/svg+xml',
      body: PICTURE,
    }
    // While no cover is answered, the page may never be loaded: now and then
    // Chromium waits for one, though it is asked for late.
    const covers: Route[] = []
    const wait = (route: Route) => {
      asked++
      covers.push(route)
    }
    const answer = () =>
      Promise.all(covers.map((route) => route.fulfill(picture)))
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
    // F46-AC60: the mark of the service beats there, not the black stage.
    const face = link(pending).locator('.deck-cover')
    await expect
      .poll(() =>
        face.evaluate((el) => {
          const mark = getComputedStyle(el, '::before')
          return {
            background: getComputedStyle(el).backgroundColor,
            mark: mark.opacity,
            beats: mark.animationName.includes('cover-beats'),
          }
        }),
      )
      .toEqual({ background: waiting, mark: '1', beats: true })
    // F03-AC292: its cover comes, and the slide comes forward out of the mark.
    const seen = pending.waitForFunction(() => {
      const face = document.querySelector('.deck-cover[data-landing]')
      const image = face?.querySelector('img[data-cover]')
      if (!face || !image) return null
      const slide = face.closest('.slide')!
      return {
        moves: getComputedStyle(image).animationName,
        mark: getComputedStyle(face, '::before').animationName,
        coloured:
          getComputedStyle(face, '::before').getPropertyValue(
            '--mark-colour',
          ) === getComputedStyle(slide).getPropertyValue('--slide-colour'),
        small:
          image.getBoundingClientRect().width <
          face.getBoundingClientRect().width,
      }
    })
    await answer()
    expect(await (await seen).jsonValue()).toEqual({
      moves: 'cover-lands',
      mark: 'cover-lands',
      coloured: true,
      small: true,
    })
    await link(pending).locator('.deck-cover[data-loaded]').waitFor()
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
    ).toBe(rest)
    await failed.close()

    const loaded = await open(path, 1280, true, (route) =>
      route.fulfill(picture),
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
    // A loaded cover is marked, so the mark is gone behind a transparent image.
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
      .toEqual({ loaded: true, background: rest, before: 'none' })
    await loaded.close()
  },
  30000,
)

test('F46-AC54 F46-AC56 F46-AC21: Given a 375px screen, When a reader opens an external slide and an admin opens the add form, Then the confirmation and form fit the screen', async () => {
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
  const source = page.getByRole('link', { name: '配信元で開く ↗' }).first()
  expect(await source.getAttribute('rel')).toBe(
    'noopener noreferrer nofollow ugc',
  )
  await source.click()
  expect(
    await page.getByRole('dialog').getByRole('link').getAttribute('href'),
  ).toBe(url)
  expect(await page.evaluate(overflow)).toBe(0)
  await page.goto(TEST_ORIGIN + '/link/connpass.com/event/8')
  const addToExternalOnly = page.getByRole('link', { name: 'スライドを足す' })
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

test('F46-AC53: Given an admin on the page of a community and on that of a gathering, When they add a slide from each, Then the form is empty or knows the gathering, and saving leads back to where they were', async () => {
  const community = '/@kanagawapm'
  const gathering = '/link/connpass.com/event/2'
  const meetingUrl = 'https://kanagawapm.connpass.com/event/2/'
  const page = await open(community, 375)
  // The router shows the next page a moment before it changes the address,
  // so each move is complete only when the address is the new page's.
  const form = TEST_ORIGIN + '/communities/3/external-talks/new?'
  for (const [path, known] of [
    [community, ''],
    [gathering, meetingUrl],
  ] as const) {
    await page.goto(TEST_ORIGIN + path)
    const add = page.getByRole('link', { name: 'スライドを足す' })
    expect((await add.boundingBox())?.height).toBeGreaterThanOrEqual(44)
    await add.click()
    await page.waitForURL((url) => url.href.startsWith(form))
    expect(await page.getByLabel('回の URL').inputValue()).toBe(known)
    expect(await page.evaluate(overflow)).toBe(0)
    const title = 'Added from ' + path.split('/').at(-1)
    const res = await server.fetch(
      new Request(page.url(), {
        method: 'POST',
        headers: { Cookie: cookie, Origin: TEST_ORIGIN },
        body: new URLSearchParams({
          meetingUrl,
          url: 'https://docs.example/' + encodeURIComponent(title),
          title,
        }),
      }),
      env,
    )
    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toBe(path)
    await page.goto(TEST_ORIGIN + path)
    expect(await page.getByRole('link', { name: title }).count()).toBe(1)
  }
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
