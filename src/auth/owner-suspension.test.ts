import { SETTINGS_PATHS } from '../site/settings-list'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { openTestBrowser } from '../test-open-browser'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import {
  accounts,
  decks,
  previewLaunches,
  profiles,
  reports,
  suspensions,
} from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { CONTACT_ADDRESS } from '../site/legal-paths'
import { applySuspensionCommand } from '../publication/suspension-store'
import {
  INVITED_ID,
  OWNER_ID,
  resetTables,
  seedDeployment,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
  withInvited,
} from '../publication/test-support'

const platform = await getPlatformProxy<Env>({ persist: false })
const database = platform.env.DB
const db = drizzle(database)
const env = withInvited(testEnv(platform.env))
const reason = 'Repeated abuse <script>alert("stop")</script> & impersonation'
const operator = 'private-operator@example.com'
const suspendedAt = 1794952800
const title = 'Private management title'
const slug = 'private-talk'
const deckId = 'owner-deck'
const slide = '/@reader/public-talk'
let cookie = ''
let reader = ''
let deploymentId = ''

beforeAll(() => applyMigrations(database))
beforeEach(async () => {
  await resetTables(database)
  cookie = await signIn(env, 'owner', { name: 'Owner' })
  reader = await signIn(env, 'reader', { id: INVITED_ID })
  deploymentId = await seedPublic(database, deckId, 1, title, OWNER_ID, slug)
  await seedPublic(
    database,
    'reader-deck',
    1,
    'Reader talk',
    INVITED_ID,
    'public-talk',
  )
  await applySuspensionCommand(database, {
    userId: OWNER_ID,
    command: { kind: 'suspend', reason, operator },
    now: suspendedAt,
  })
})
afterAll(() => platform.dispose())

const send = (path: string, session = cookie, init: RequestInit = {}) => {
  const headers = new Headers(init.headers)
  headers.set('Cookie', session)
  return server.fetch(
    new Request(`${TEST_ORIGIN}${path}`, { ...init, headers }),
    env,
  )
}

const post = (
  path: string,
  fields: Record<string, string> = {},
  session = cookie,
  origin: string | null = TEST_ORIGIN,
) =>
  send(path, session, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      ...(origin === null ? {} : { Origin: origin }),
    },
    body: new URLSearchParams(fields),
  })

const ownerDeck = () =>
  db.select().from(decks).where(eq(decks.id, deckId)).get()
const suspensionRows = () => db.select().from(suspensions)

test.each([
  ['ja', 'アカウントは停止中です', '停止した日時'],
  ['en', 'Your account is suspended', 'Suspended at'],
])(
  'F17-AC32: Given a suspended owner using %s, When opening the dashboard, Then only the escaped notice, contact and account actions are shown',
  async (lang, heading, timeLabel) => {
    const response = await send(`/my/slides?lang=${lang}`)
    expect(response.status).toBe(403)
    expect(response.headers.get('Content-Type')).toContain('text/html')
    expect(response.headers.get('Cache-Control')).toContain('no-store')
    expect(response.headers.get('Content-Security-Policy')).toContain(
      "form-action 'self'",
    )
    const page = await response.text()
    expect(page).toContain(`<html lang="${lang}">`)
    expect(page).toContain(`<h1>${heading}</h1>`)
    expect(page).toContain('Repeated abuse &lt;script&gt;')
    expect(page).toContain('&lt;/script&gt; &amp; impersonation')
    expect(page).not.toContain('<script>')
    expect(page).toContain(timeLabel)
    expect(page).toContain(
      `datetime="${new Date(suspendedAt * 1000).toISOString()}"`,
    )
    expect(page).toContain('href="/contact"')
    expect(page).toContain(CONTACT_ADDRESS)
    // F36-AC46: the notice leads to the article on objecting.
    expect(page).toContain('href="/help/safety/appeal"')
    expect(page).toContain('action="/account/delete"')
    expect(page).toContain('name="confirm"')
    expect(page).toContain('action="/auth/logout"')
    // The header shows no account area: asking who is signed in is refused
    // for a suspended owner, and would draw them the way in, or a menu kept
    // from before. Signing out and leaving are in the page itself.
    expect(page).toContain('<header class="site-header"')
    expect(page).not.toContain('data-account')
    expect(page).not.toContain('href="/auth/github"')
    // The one in the head only brings the faces of names.
    expect(page.match(/<noscript>.*?<\/noscript>/gs)).toEqual([
      expect.stringMatching(/^<noscript><link rel="stylesheet"/),
    ])
    for (const absent of [
      title,
      slug,
      operator,
      '/my/slides/new',
      '/my/slides/connect',
      '/publication',
      '/uploads',
    ])
      expect(page).not.toContain(absent)
  },
)

test.each([
  '/my/slides',
  `/my/slides/${slug}`,
  '/settings',
  ...Object.values(SETTINGS_PATHS),
  '/auth/owner',
])(
  'F17-AC32: Given a suspended owner, When opening %s, Then the same suspended page is returned',
  async (path) => {
    const response = await send(path)
    expect(response.status).toBe(403)
    expect(await response.text()).toContain('アカウントは停止中です')
  },
)

test.each([
  '/api/slides',
  `/api/slides/${slug}/publication`,
  `/api/slides/${slug}/deployments`,
  '/api/session',
])(
  'F17-AC32: Given a suspended owner, When reading %s, Then JSON says Account suspended without private details',
  async (path) => {
    const response = await send(path)
    expect(response.status).toBe(403)
    expect(response.headers.get('Content-Type')).toContain('application/json')
    expect(response.headers.get('Cache-Control')).toContain('no-store')
    expect(await response.json()).toEqual({ error: 'Account suspended' })
  },
)

test.each(['publish', 'pause', 'resume'])(
  'F17-AC32: Given a suspended owner, When posting %s through the publication form and API, Then both refuse it and stored publication is unchanged',
  async (action) => {
    const before = await ownerDeck()
    expect(before).toBeDefined()
    const fields: Record<string, string> = {
      action,
      expectedRevision: String(before?.revision),
      ...(action === 'publish' ? { deploymentId } : {}),
    }
    const form = await post(`/my/slides/${slug}/publication`, fields)
    expect(form.status).toBe(403)
    expect(await form.text()).toContain('アカウントは停止中です')
    const api = await send(`/api/slides/${slug}/publication`, cookie, {
      method: 'POST',
      headers: { Origin: TEST_ORIGIN, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...fields, expectedRevision: before?.revision }),
    })
    expect(api.status).toBe(403)
    expect(await api.json()).toEqual({ error: 'Account suspended' })
    expect(await ownerDeck()).toEqual(before)
  },
)

test('F17-AC32: Given a suspended owner, When asking for the viewer of a version not public, Then it is 404 and no launch is created', async () => {
  const fresh = await seedDeployment(database, deckId)
  const response = await send(`/@owner/${slug}?v=${fresh}`)
  expect(response.status).toBe(404)
  expect(await db.select().from(previewLaunches)).toEqual([])
})

test('F17-AC33: Given a suspended owner, When deleting one deck, Then it is refused and the entire deck row remains unchanged', async () => {
  const before = await ownerDeck()
  expect(before?.deleted_at).toBeNull()
  const response = await post(`/my/slides/${slug}/delete`, { confirm: slug })
  expect(response.status).toBe(403)
  expect(await response.text()).toContain('アカウントは停止中です')
  expect(await ownerDeck()).toEqual(before)
})

test('F17-AC33: Given a suspended owner, When confirming account deletion, Then their decks and profile disappear but the suspension remains', async () => {
  const before = await suspensionRows()
  expect(
    await db.select().from(profiles).where(eq(profiles.user_id, OWNER_ID)),
  ).toHaveLength(1)
  const response = await post('/account/delete', { confirm: 'Owner' })
  expect(response.status).toBe(303)
  expect(response.headers.get('Location')).toBe('/goodbye')
  // Account deletion keeps deck rows for the existing asynchronous purge.
  expect(await ownerDeck()).toMatchObject({
    deleted_at: expect.any(Number),
    public_deployment_id: null,
  })
  expect(
    await db.select().from(accounts).where(eq(accounts.user_id, OWNER_ID)),
  ).toEqual([])
  expect(
    await db.select().from(profiles).where(eq(profiles.user_id, OWNER_ID)),
  ).toEqual([])
  expect(await suspensionRows()).toEqual(before)
  expect((await send('/api/slides')).status).toBe(401)
  expect((await send('/@owner')).status).toBe(404)
  expect((await send(`/@owner/${slug}`)).status).toBe(404)
  expect((await send(slide, reader)).status).toBe(200)
})

test.each([null, 'https://elsewhere.example'])(
  'F17-AC33: Given a suspended owner and Origin %j, When posting account deletion, Then CSRF protection refuses it and the account remains',
  async (origin) => {
    const before = await ownerDeck()
    const response = await post(
      '/account/delete',
      { confirm: 'owner' },
      cookie,
      origin,
    )
    expect(response.status).toBe(403)
    expect(await ownerDeck()).toEqual(before)
    expect(
      await db.select().from(accounts).where(eq(accounts.user_id, OWNER_ID)),
    ).toHaveLength(1)
  },
)

test('F17-AC33: Given a suspended owner, When the account confirmation is wrong, Then deletion is refused and the account remains', async () => {
  const before = await ownerDeck()
  const response = await post('/account/delete', { confirm: 'someone-else' })
  expect(response.status).toBe(400)
  expect(await response.text()).toContain('一致しません')
  expect(await ownerDeck()).toEqual(before)
  expect(
    await db.select().from(accounts).where(eq(accounts.user_id, OWNER_ID)),
  ).toHaveLength(1)
})

test('F17-AC30: Given a suspended owner who deleted their account, When signing in again with the same address, Then the same suspension reason is shown', async () => {
  const before = await suspensionRows()
  expect((await post('/account/delete', { confirm: 'owner' })).status).toBe(303)
  // Their old handle is held for 90 days (F30-AC4), so they choose another.
  const again = await signIn(env, 'owner', { handle: 'owner-again' })
  expect(again).not.toBe('')
  const response = await send('/my/slides', again)
  expect(response.status).toBe(403)
  expect(await response.text()).toContain('Repeated abuse &lt;script&gt;')
  expect(await suspensionRows()).toEqual(before)
})

test('F17-AC31: Given a suspended reader of another author’s deck, When opening or submitting a report, Then the suspended notice is shown and nothing is stored', async () => {
  const form = await send(`/reports/new?slide=${encodeURIComponent(slide)}`)
  const submitted = await post('/reports', { slide, reason: 'nuisance' })
  for (const response of [form, submitted]) {
    expect(response.status).toBe(403)
    expect(await response.text()).toContain('アカウントは停止中です')
  }
  expect(await db.select().from(reports)).toEqual([])
})

test('F17-AC32: Given a suspended owner, When signing in and opening their slides, Then sign-in succeeds and the list is the suspended page', async () => {
  const again = await signIn(env)
  expect(again).not.toBe('')
  const dashboard = await send('/my/slides', again)
  expect(dashboard.status).toBe(403)
  expect(await dashboard.text()).toContain('アカウントは停止中です')
})

test('F17-AC32: Given a suspended owner, When signing out, Then the session is ended', async () => {
  const response = await post('/auth/logout')
  expect(response.status).toBe(303)
  expect(response.headers.get('Location')).toBe('/')
  expect(
    response.headers
      .getSetCookie()
      .some((value) => /^__Host-slide_owner=;.*Max-Age=0/.test(value)),
  ).toBe(true)
  expect((await send('/auth/owner')).status).toBe(401)
  expect((await send('/api/slides')).status).toBe(401)
})

test.each([slide, '/@reader'])(
  'F17-AC32: Given a suspended reader, When opening another author’s public page %s, Then it remains readable',
  async (path) => {
    const response = await send(path)
    expect(response.status).toBe(200)
    const page = await response.text()
    expect(page).toContain('Reader talk')
    expect(page).not.toContain('アカウントは停止中です')
  },
)

test('F17-AC32: Given a suspended owner with an active session, When the suspension row is deleted, Then the same session can manage and publish again', async () => {
  expect((await send('/my/slides')).status).toBe(403)
  await db.delete(suspensions).where(eq(suspensions.user_id, OWNER_ID))
  const response = await send('/my/slides')
  expect(response.status).toBe(200)
  expect(await response.text()).toContain(slug)
  const before = await ownerDeck()
  const publication = await post(`/my/slides/${slug}/publication`, {
    action: 'pause',
    expectedRevision: String(before?.revision),
  })
  expect(publication.status).toBe(303)
  expect(publication.headers.get('Location')).toContain('result=applied')
  expect((await ownerDeck())?.paused_at).toEqual(expect.any(Number))
})

test('F17-AC32: Given another owner who is not suspended, When reading their management pages and API, Then their normal access is unaffected', async () => {
  for (const path of [
    '/my/slides',
    '/my/slides/public-talk',
    '/settings',
    ...Object.values(SETTINGS_PATHS),
  ]) {
    const response = await send(path, reader)
    expect(response.status).toBe(200)
    expect(await response.text()).not.toContain('アカウントは停止中です')
  }
  const owner = await send('/auth/owner', reader)
  expect(owner.status).toBe(200)
  expect(await owner.json()).toEqual({ userId: INVITED_ID, login: 'reader' })
  expect((await send('/api/slides', reader)).status).toBe(200)
  expect(
    (await send('/api/slides/public-talk/publication', reader)).status,
  ).toBe(200)
})

test.each(['ja', 'en'])(
  'F17-AC32, F28-AC77: Given a suspended owner without JavaScript in %s, When a mistyped handle is corrected, Then the first submission retains the account and the second reaches goodbye',
  async (lang) => {
    const listener = createServer(async (incoming, outgoing) => {
      const chunks: Buffer[] = []
      for await (const chunk of incoming) chunks.push(chunk as Buffer)
      const headers = new Headers()
      for (const [name, value] of Object.entries(incoming.headers))
        if (typeof value === 'string' && name !== 'host')
          headers.set(name, value)
      const method = incoming.method
      const response = await send(incoming.url ?? '/', cookie, {
        method,
        headers,
        body: method === 'POST' ? Buffer.concat(chunks) : undefined,
      })
      outgoing.writeHead(response.status, Object.fromEntries(response.headers))
      outgoing.end(Buffer.from(await response.arrayBuffer()))
    })
    const browser = await openTestBrowser()
    try {
      listener.listen(0, '127.0.0.1')
      await once(listener, 'listening')
      const address = listener.address()
      if (!address || typeof address === 'string')
        throw new Error('Missing TCP address')
      const origin = 'http://127.0.0.1:' + address.port
      const page = await browser.newPage({
        javaScriptEnabled: false,
        locale: lang,
        viewport: { width: 375, height: 800 },
      })
      const suspended = await page.goto(origin + '/my/slides?lang=' + lang)
      expect(suspended?.status()).toBe(403)
      expect(await page.getByText(reason, { exact: true }).count()).toBe(1)
      expect(await page.getByText(operator).count()).toBe(0)
      const note = page.locator('#leave-confirm-note')
      expect(await note.locator('code').textContent()).toBe('owner')
      expect(await note.innerText()).toBe(
        lang === 'ja'
          ? 'あなたのハンドルは owner です。'
          : 'Your handle is owner.',
      )
      const confirm = page.locator('input[name="confirm"]')
      await confirm.fill('wrong')
      await confirm.press('Enter')
      expect(await page.locator('h1').innerText()).toBe(
        lang === 'ja'
          ? '退会できませんでした'
          : 'Could not delete your account',
      )
      expect(await db.$count(accounts, eq(accounts.user_id, OWNER_ID))).toBe(1)
      await page.locator('main a[href="/settings/account"]').click()
      await confirm.fill('owner')
      await confirm.press('Enter')
      await page.waitForURL(origin + '/goodbye')
      expect(await page.locator('h1').innerText()).toBe(
        lang === 'ja' ? '退会しました' : 'Your account is deleted',
      )
      expect(await page.locator('main a[href="/"]').count()).toBe(1)
      expect(await db.$count(accounts, eq(accounts.user_id, OWNER_ID))).toBe(0)
    } finally {
      await browser.close()
      listener.closeAllConnections()
      await new Promise<void>((resolve) => listener.close(() => resolve()))
    }
  },
)
