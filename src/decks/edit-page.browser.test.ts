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
      body: chunks.length ? Buffer.concat(chunks) : undefined,
    }),
    { ...env, PUBLIC_ORIGIN: origin } as Env,
  )
  outgoing.writeHead(response.status, Object.fromEntries(response.headers))
  outgoing.end(Buffer.from(await response.arrayBuffer()))
})
async function ownerPage(lang: string, javaScriptEnabled = false) {
  const context = await browser.newContext({ locale: lang, javaScriptEnabled })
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
      expect(await page.locator('h1').innerText()).toBe(
        lang === 'ja' ? 'スライドの編集' : 'Edit slide',
      )
      expect(await page.locator('.edit-look-title').innerText()).toBe('Talk')
      await page.locator('#delete > summary').click()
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
      expect(await page.locator('h1').innerText()).toBe(
        lang === 'ja' ? 'スライドの編集' : 'Edit slide',
      )
      expect(await page.locator('.edit-look-title').innerText()).toBe('Talk')
    } finally {
      await page.context().close()
    }
  },
)

test('Given the private editor without scripts, When the owner adds and removes a related link, Then the forms persist the title as text, the article section uses the shared sheet, and an empty title is told in its line', async () => {
  const page = await ownerPage('en')
  try {
    const article = page.locator('[data-deck-frame="article"]')
    expect(await article.locator('style').count()).toBe(0)
    expect(
      await article
        .locator('.edit-row-name')
        .evaluate((el) => getComputedStyle(el).display),
    ).toBe('flex')
    const links = page.locator('[data-deck-frame="links"]')
    await links.locator('summary').click()
    const title = 'Notes <draft> & slides'
    await links.locator('#link-url').fill('https://example.org/notes')
    await links.locator('#link-title').fill(title)
    await links.locator('.link-form button').click()
    const row = links.locator('.link-row').getByText(title, { exact: true })
    await row.waitFor()
    const saved = () =>
      env.DB.prepare('SELECT title FROM related_links WHERE url = ?')
        .bind('https://example.org/notes')
        .first<string>('title')
    expect(await saved()).toBe(title)
    await links.locator('.link-row button').click()
    await row.waitFor({ state: 'detached' })
    expect(await saved()).toBeNull()

    // A title left empty is no silent end to saving another line.
    const line = (name: string) => page.locator('#' + name)
    await line('title').locator('summary').click()
    await page.locator('#deck-title').fill('')
    await line('description').locator('summary').click()
    await page.locator('#deck-description').fill('Two lines,\nof one talk')
    await line('description').getByRole('button', { name: 'Save' }).click()
    await line('title').getByRole('alert').waitFor()
    expect(await line('title').getByRole('alert').innerText()).toBe(
      'Use a title of 1 to 200 characters.',
    )
    expect(await line('description').locator('summary').innerText()).toContain(
      'Two lines,',
    )
  } finally {
    await page.context().close()
  }
})

test('F03-AC256, F03-AC257, F03-AC258: Given the editor, When the owner types a title, goes to the description, gives one up and saves the other, Then the reader view follows, one line is open at a time and nothing typed is lost', async () => {
  await env.DB.prepare(
    "UPDATE decks SET manual_title = 'Talk', manual_description = ? WHERE slug = ?",
  )
    .bind('Two lines,\r\nof one talk', 'talk')
    .run()
  const page = await ownerPage('ja', true)
  try {
    const seen = {
      title: page.locator('.edit-look-title'),
      description: page.locator('.edit-look-description'),
    }
    const line = (name: string) => page.locator('#' + name + ' > summary')
    const openLines = () =>
      page
        .locator('details.edit-item[open]')
        .evaluateAll((lines) => lines.map(({ id }) => id))
    // The parts have their scripts once a press puts the cursor in the field.
    const ready = async () => {
      await line('title').click()
      if (
        await page.locator('#deck-title').evaluate((el) => el.matches(':focus'))
      )
        return true
      if ((await openLines()).length) await line('title').click()
      return false
    }
    await expect.poll(ready).toBe(true)
    // What was saved with several lines is no change of its own.
    expect(await page.locator('[data-unsaved]').count()).toBe(0)

    await page.keyboard.type(' again')
    expect(await seen.title.innerText()).toBe('Talk again')

    await line('description').click()
    expect(await openLines()).toEqual(['description'])
    expect(await line('title').innerText()).toContain('保存していません')
    await page.locator('#deck-description').fill('What it was about')
    expect(await seen.description.innerText()).toBe('What it was about')

    // Given up: the description alone goes back, and the title is still there.
    await page.getByRole('button', { name: 'やめる' }).click()
    expect(await openLines()).toEqual([])
    await expect
      .poll(() => seen.description.innerText())
      .toBe('Two lines,\nof one talk')
    expect(await seen.title.innerText()).toBe('Talk again')

    // Nothing else is done on the page while something would be lost with it.
    const published = () =>
      env.DB.prepare('SELECT public_deployment_id FROM decks WHERE slug = ?')
        .bind('talk')
        .first<string>('public_deployment_id')
    const notSaved = page.locator('#title [data-not-saved]')
    await page.getByRole('button', { name: '公開を止める' }).click()
    await notSaved.waitFor()
    expect(await openLines()).toEqual(['title'])
    expect(await page.locator('#deck-title').inputValue()).toBe('Talk again')
    expect(await published()).not.toBeNull()
    await line('title').click()
    await page.locator('[data-drop-input]').setInputFiles({
      name: 'index.html',
      mimeType: 'text/html',
      buffer: Buffer.from('<title>Dropped</title>'),
    })
    await notSaved.waitFor()
    expect(await page.locator('[data-drop-zone][data-busy]').count()).toBe(0)
    await line('title').click()
    await page.locator('[data-deck-frame="article"] a.button-secondary').click()
    await notSaved.waitFor()
    expect(new URL(page.url()).pathname).toBe('/my/slides/talk')
    await line('title').click()

    // A version that arrives while something is typed waits for it, however that ends.
    await line('title').click()
    await page.getByRole('button', { name: 'やめる' }).click()
    let arrive = () => {}
    const arrived = new Promise<void>((resolve) => (arrive = resolve))
    await page.route('**/api/**', async (route) => {
      await arrived
      await route.continue()
    })
    await page.locator('[data-drop-input]').setInputFiles({
      name: 'index.html',
      mimeType: 'text/html',
      buffer: Buffer.from('<title>Dropped</title>'),
    })
    await page.locator('[data-drop-zone][data-busy]').waitFor()
    await line('title').click()
    await page.keyboard.type('!')
    arrive()
    await notSaved.waitFor()
    expect(await page.locator('#deck-title').inputValue()).toBe('Talk!')
    await page.keyboard.press('Backspace')
    await Promise.all([
      page.waitForEvent('load'),
      page.locator('#deck-title').blur(),
    ])
    await page.getByRole('button', { name: 'この版を公開する' }).waitFor()
    await expect.poll(ready).toBe(true)
    await page.keyboard.type(' again')

    // Saved from the line of the description, with the title that was typed.
    await line('description').click()
    await page.locator('#deck-description').fill('Written later')
    await page.getByRole('button', { name: '保存する' }).click()
    await page.waitForURL('**/my/slides/talk?metadata=saved')
    expect(await line('title').innerText()).toContain('Talk again')
    expect(await line('description').innerText()).toContain('Written later')
    await page.getByRole('button', { name: '公開を止める' }).click()
    await expect.poll(published).toBeNull()
  } finally {
    await page.context().close()
  }
})
