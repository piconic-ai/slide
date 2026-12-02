import { readFile } from 'node:fs/promises'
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
import { accountPicker } from './account-picker'

const origin = 'https://slide.example'
const accounts = [
  { userId: 'a1', handle: 'haru', name: '春', avatarUrl: '/avatars/a1?v=u1' },
  { userId: 'a2', handle: 'haruka', name: '遥', avatarUrl: null },
]
const picker = accountPicker(
  {
    id: 'account',
    label: 'ハンドル',
    submitLabel: '任命する',
    searchPath: '/accounts',
  },
  'ja',
)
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
  await page.route(origin + '/edit', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><meta charset="utf-8"><form method="post" action="/appoint">${picker}</form><script defer src="/share.js"></script>`,
    }),
  )
  for (const file of ['share.js', 'account-picker.js']) {
    const body = await readFile('public/' + file, 'utf8')
    await page.route(origin + '/' + file, (route) =>
      route.fulfill({ contentType: 'text/javascript', body }),
    )
  }
  await page.route(origin + '/avatars/**', (route) =>
    route.fulfill({ status: 404 }),
  )
  await page.goto(origin + '/edit')
  await page.evaluate(() =>
    customElements.whenDefined('slide-account-picker').then(() => true),
  )
})
afterEach(async () => {
  await page.close()
})

test('Given matching handles, when the admin confirms one by keyboard or pointer, only its ID and handle may be submitted', async () => {
  const searches: string[] = []
  await page.route(origin + '/accounts?*', (route) => {
    const q = new URL(route.request().url()).searchParams.get('q') ?? ''
    searches.push(q)
    return route.fulfill({
      json: accounts.filter((person) => person.handle.startsWith(q)),
    })
  })
  await page.clock.install()
  const input = page.getByRole('combobox')
  const submit = page.getByRole('button', { name: '任命する' })
  await input.fill('ha')
  await input.fill('@HAR')
  await page.clock.fastForward(300)
  await page.getByRole('option', { name: /遥.*@haruka/ }).waitFor()
  expect(searches).toEqual(['har'])
  expect(await submit.isEnabled()).toBe(false)
  expect(
    await page.getByRole('option').first().locator('img').getAttribute('src'),
  ).toBe('/avatars/a1?v=u1')
  await input.press('ArrowDown')
  await input.press('Enter')
  expect(await page.getByRole('option').count()).toBe(0)
  const link = page.getByRole('link')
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
