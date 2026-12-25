/** @jsxImportSource hono/jsx */
import { readFile } from 'node:fs/promises'
import { Hono } from 'hono'
import type { Browser, Page } from 'playwright'
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  test,
} from 'vitest'
import { openTestBrowser } from '../test-open-browser'
import { AccountPicker } from '@/components/AccountPicker'
import { href as stylesheet } from '../../dist/service-css.json'
import { servicePage } from './service-page'

const origin = 'https://slide.example'
const headers = {
  'X-Service-Stylesheet': stylesheet,
  'Content-Security-Policy':
    "default-src 'self'; style-src 'self' 'unsafe-inline'; form-action 'self'",
}
const accounts = [
  { userId: 'a1', handle: 'haru', name: '春', avatarUrl: '/avatars/a1?v=u1' },
  { userId: 'a2', handle: 'haruka', name: '遥', avatarUrl: null },
]
const fixture = new Hono()
fixture.get('/away', async (c) =>
  c.html(await servicePage(c, 'Away', <h1>Away</h1>, 'narrow')),
)
fixture.get('/edit', async (c) => {
  return c.html(
    await servicePage(
      c,
      '編集',
      <form method="post" action="/appoint">
        <AccountPicker
          id="account"
          label="ハンドル"
          submitLabel="任命する"
          searchPath="/accounts"
          lang="ja"
        />
      </form>,
      'narrow',
    ),
  )
})
let browser: Browser
let page: Page

beforeAll(async () => {
  browser = await openTestBrowser()
})
afterAll(async () => {
  await browser?.close()
})
beforeEach(async () => {
  page = await browser.newPage()
  const body = await (await fixture.request('/edit')).text()
  expect(body).toMatch(/bf-s="AccountPicker_/)
  expect(body).toMatch(
    /<script type="module" src="\/components\/assets\/components\/AccountPicker\.tsx-[^"]+\.js"/,
  )
  await page.route(origin + '/edit', (route) =>
    route.fulfill({ contentType: 'text/html', headers, body }),
  )
  await page.route(origin + '/components/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    await route.fulfill({
      contentType: path.endsWith('.css') ? 'text/css' : 'text/javascript',
      body: await readFile('public' + path),
    })
  })
  await page.route(origin + '/avatars/**', (route) =>
    route.fulfill({ status: 404 }),
  )
  await page.goto(origin + '/edit')
})
afterEach(async () => {
  await page.close()
})

test.each([375, 1280])(
  'Given a %ipx screen and matching handles, when an admin confirms an account, its card aligns with the field and only its ID and handle may be submitted',
  async (width) => {
    await page.setViewportSize({ width, height: 720 })
    const searches: string[] = []
    await page.route(origin + '/accounts?*', (route) => {
      const q = new URL(route.request().url()).searchParams.get('q') ?? ''
      searches.push(q)
      return route.fulfill({
        json: accounts.filter((person) =>
          person.handle.startsWith(q.replace(/^@/, '').toLowerCase()),
        ),
      })
    })
    await page.clock.install()
    const input = page.getByRole('combobox')
    const submit = page.getByRole('button', { name: '任命する' })
    await input.fill('@@HAR')
    await page.clock.fastForward(300)
    await page.getByText('該当するアカウントが見つかりません。').waitFor()
    expect(await submit.isEnabled()).toBe(false)
    await input.fill('ha')
    await input.fill('@HAR')
    await page.clock.fastForward(300)
    await page.getByRole('option', { name: /遥.*@haruka/ }).waitFor()
    expect(searches).toEqual(['@@HAR', '@HAR'])
    // The script has started, and a handle is still typed as it is.
    expect(await input.getAttribute('spellcheck')).toBe('false')
    expect(await input.getAttribute('autocapitalize')).toBe('none')
    const fieldWidth = await input.evaluate(
      (node) => node.getBoundingClientRect().width,
    )
    expect(
      await page
        .getByRole('listbox')
        .evaluate((node) => node.getBoundingClientRect().width),
    ).toBe(fieldWidth)
    expect(await submit.isEnabled()).toBe(false)
    expect(
      await page.getByRole('option').first().locator('img').getAttribute('src'),
    ).toBe('/avatars/a1?v=u1')
    const face = page.getByRole('option').first().locator('.person-face')
    await face.locator('img[hidden]').waitFor({ state: 'attached' })
    expect((await face.textContent())?.trim()).toBe('春')
    await input.press('ArrowDown')
    await input.press('Enter')
    expect(await page.getByRole('option').count()).toBe(0)
    const link = page.getByRole('link', {
      name: '別のタブでプロフィールを見る',
    })
    expect(
      await page
        .locator('.account-card')
        .evaluate((node) => node.getBoundingClientRect().width),
    ).toBe(fieldWidth)
    expect(await link.getAttribute('href')).toBe('/@haruka')
    expect(await link.getAttribute('target')).toBe('_blank')
    expect(await page.locator('input[name=userId]').inputValue()).toBe('a2')
    await input.fill('haru')
    expect(await submit.isEnabled()).toBe(false)
    expect(await link.count()).toBe(0)
    await page.clock.fastForward(300)
    await page.getByRole('option', { name: /春.*@haru/ }).click()
    await page.route(origin + '/appoint', (route) =>
      route.fulfill({ body: 'OK' }),
    )
    const [request] = await Promise.all([
      page.waitForRequest(origin + '/appoint'),
      submit.click(),
    ])
    expect(new URLSearchParams(request.postData() ?? '')).toEqual(
      new URLSearchParams({ userId: 'a1', handle: 'haru' }),
    )
  },
)

test('Given two accounts with portraits, selecting each shows its own portrait and responsive sources', async () => {
  const people = accounts.map((person) => ({
    ...person,
    avatarUrl: '/avatars/' + person.userId,
  }))
  await page.route(origin + '/accounts?*', (route) =>
    route.fulfill({ json: people }),
  )
  for (const person of people) {
    await page.getByRole('combobox').fill('har')
    await page.getByRole('option').filter({ hasText: person.name }).click()
    const image = page.locator('.account-card img')
    expect(await image.getAttribute('src')).toBe(person.avatarUrl)
    expect(await image.getAttribute('srcset')).toBe(
      person.avatarUrl + '?s=96 96w, ' + person.avatarUrl + ' 256w',
    )
  }
})

test('Given a highlighted account, when Enter is held, only activating the appointment button submits the form', async () => {
  await page.route(origin + '/accounts?*', (route) =>
    route.fulfill({ json: accounts }),
  )
  const form = page.locator('form')
  await form.evaluate((form) =>
    form.addEventListener('submit', (event) => {
      event.preventDefault()
      form.dataset.submitted = 'yes'
    }),
  )
  const input = page.getByRole('combobox')
  await input.fill('har')
  await page.getByRole('option').first().waitFor()
  await page.keyboard.down('Enter')
  await page.keyboard.down('Enter')
  await page.keyboard.up('Enter')
  expect(await input.inputValue()).toBe('@haru')
  expect(await form.getAttribute('data-submitted')).toBeNull()
  await page.getByRole('button', { name: '任命する' }).press('Enter')
  expect(await form.getAttribute('data-submitted')).toBe('yes')
})

test('Given ten matches on a short screen, arrow keys scroll the highlighted account into view and preserve input focus', async () => {
  await page.setViewportSize({ width: 375, height: 400 })
  const matches = Array.from({ length: 10 }, (_, i) => ({
    userId: String(i),
    handle: 'haru-' + i,
    name: '春 ' + i,
    avatarUrl: null,
  }))
  await page.route(origin + '/accounts?*', (route) =>
    route.fulfill({ json: matches }),
  )
  const input = page.getByRole('combobox')
  const list = page.getByRole('listbox')
  await input.fill('haru')
  await list.waitFor()
  for (const key of ['ArrowDown', 'ArrowUp']) {
    for (let i = 0; i < 9; i++) await input.press(key)
    const last = key === 'ArrowDown'
    const selected = list.getByRole('option', { selected: true })
    expect(await selected.textContent()).toContain(last ? '@haru-9' : '@haru-0')
    expect(
      await selected.evaluate((row) => {
        const bounds = row.getBoundingClientRect()
        const listBounds = row.parentElement!.getBoundingClientRect()
        return (
          bounds.top >= Math.max(0, listBounds.top) &&
          bounds.bottom <= Math.min(innerHeight, listBounds.bottom)
        )
      }),
    ).toBe(true)
    expect(await list.evaluate((node) => node.scrollTop > 0)).toBe(last)
    expect(
      await input.evaluate((node) => document.activeElement === node),
    ).toBe(true)
  }
})

test('Given a pending lookup, when the admin edits again, a late result cannot replace a newer empty result', async () => {
  const pending = Promise.withResolvers<void>()
  const started = Promise.withResolvers<void>()
  const finished = Promise.withResolvers<void>()
  await page.route(origin + '/accounts?*', async (route) => {
    if (new URL(route.request().url()).searchParams.get('q') === 'har') {
      started.resolve()
      await pending.promise
      try {
        await route.fulfill({ json: accounts })
      } finally {
        finished.resolve()
      }
      return
    }
    return route.fulfill({ json: [] })
  })
  const input = page.getByRole('combobox')
  await input.fill('har')
  await started.promise
  await input.fill('xyz')
  await page.getByText('該当するアカウントが見つかりません。').waitFor()
  pending.resolve()
  await finished.promise
  expect(
    await page.getByText('該当するアカウントが見つかりません。').isVisible(),
  ).toBe(true)
  expect(await page.getByRole('option').count()).toBe(0)
  expect(await page.getByRole('button', { name: '任命する' }).isEnabled()).toBe(
    false,
  )
})

test('Given IME input, searching waits for the composition to finish', async () => {
  const searches: string[] = []
  await page.route(origin + '/accounts?*', (route) => {
    searches.push(new URL(route.request().url()).searchParams.get('q') ?? '')
    return route.fulfill({ json: accounts })
  })
  const input = page.getByRole('combobox')
  await page.clock.install()
  await input.focus()
  await input.evaluate((field: HTMLInputElement) => {
    field.dispatchEvent(
      new CompositionEvent('compositionstart', { bubbles: true }),
    )
    field.value = 'har'
    field.dispatchEvent(
      new InputEvent('input', { bubbles: true, isComposing: true }),
    )
  })
  await page.clock.fastForward(300)
  expect(searches).toEqual([])
  await input.dispatchEvent('compositionend')
  await page.clock.fastForward(300)
  await page.getByRole('option').first().waitFor()
  expect(searches).toEqual(['har'])
})

test('F30-AC77: Given a pending lookup, when the admin leaves and returns, its late response cannot select an account', async () => {
  const away = await (await fixture.request('/away')).text()
  await page.route(origin + '/away', (route) =>
    route.fulfill({ contentType: 'text/html', headers, body: away }),
  )
  const opened = await page.evaluate(() => performance.timeOrigin)
  let startedOnce = false
  const started = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  await page.route(origin + '/accounts?*', async (route) => {
    if (startedOnce) return route.fulfill({ json: [] })
    startedOnce = true
    started.resolve()
    await release.promise
    await route.fulfill({ json: accounts })
  })
  try {
    await page.getByRole('combobox').fill('har')
    await started.promise
    // Activating without moving focus distinguishes disposal from input blur.
    await page.evaluate(() => {
      const link = document.createElement('a')
      link.href = '/away'
      document.body.appendChild(link)
      link.click()
    })
    await page.getByRole('heading', { name: 'Away' }).waitFor()
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(opened)
    await page.goBack()
    const input = page.getByRole('combobox')
    await input.waitFor()
    await input.fill('har')
    await page.getByText('該当するアカウントが見つかりません。').waitFor()
    const received = page.waitForResponse((response) =>
      response.url().includes('/accounts?'),
    )
    release.resolve()
    await (await received).finished()
    expect(await input.inputValue()).toBe('har')
    expect(await page.getByRole('option').count()).toBe(0)
    expect(
      await page.getByRole('button', { name: '任命する' }).isDisabled(),
    ).toBe(true)
  } finally {
    release.resolve()
  }
})

test('Given a handle entered before hydration, loading the picker preserves the text and searches for it', async () => {
  const pending = Promise.withResolvers<void>()
  await page.route('**/AccountPicker.tsx-*.js', async (route) => {
    await pending.promise
    await route.fallback()
  })
  await page.route(origin + '/accounts?*', (route) =>
    route.fulfill({ json: accounts }),
  )
  await page.reload({ waitUntil: 'commit' })
  const input = page.getByRole('combobox')
  await input.fill('har')
  const request = page.waitForRequest(
    (request) =>
      new URL(request.url()).pathname === '/accounts' &&
      new URL(request.url()).searchParams.get('q') === 'har',
  )
  pending.resolve()
  await request
  expect(await input.inputValue()).toBe('har')
  await page.getByRole('option', { name: /遥.*@haruka/ }).waitFor()
  expect(await page.getByRole('button', { name: '任命する' }).isEnabled()).toBe(
    false,
  )
})
