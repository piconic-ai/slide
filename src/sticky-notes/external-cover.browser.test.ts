import { leaveOpeningOut } from '../test-open-browser'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:https'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, type Browser, type BrowserContext } from 'playwright'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { saveExternalCover } from '../communities/external-cover-store'
import { addExternalTalk } from '../communities/external-talk-store'
import { seedCommunity } from '../communities/test-communities'
import { applyMigrations } from '../db/test-migrations'
import server from '../app/routes'
import {
  INVITED_ID,
  OWNER_ID,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)
const talkUrl = 'https://slides.example/talk'
const imageUrl = 'https://covers.example.com/cover.png'
let browser: Browser
let cookie: string
let other: string
let images: Server

function createImageServer() {
  const dir = mkdtempSync(join(tmpdir(), 'sticky-cover-'))
  try {
    const key = join(dir, 'key.pem')
    const cert = join(dir, 'cert.pem')
    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-days',
        '1',
        '-subj',
        '/CN=covers.example.com',
        '-keyout',
        key,
        '-out',
        cert,
      ],
      { stdio: 'pipe' },
    )
    // As wide as a small cover: a browser counts the pixels of one by that.
    const image =
      '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="270"/>'
    return createServer(
      { key: readFileSync(key), cert: readFileSync(cert) },
      (request, response) => {
        if (request.url !== new URL(imageUrl).pathname) {
          response.writeHead(404).end()
          return
        }
        response.writeHead(200, { 'Content-Type': 'image/svg+xml' })
        response.end(image)
      },
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

beforeAll(async () => {
  await applyMigrations(env.DB)
  cookie = await signIn(env)
  other = await signIn(env, 'other', { id: INVITED_ID })
  await seedCommunity(env.DB, {
    id: 1,
    handle: 'conf',
    links: ['https://events.openwebconf.org/'],
  })
  const listing = await addExternalTalk(env.DB, {
    communityId: 1,
    addedBy: OWNER_ID,
    now: 20,
    meetingUrl: 'https://events.openwebconf.org/day',
    url: talkUrl,
    title: 'External title',
    presenter: 'Guest speaker',
    playerUrl: null,
  })
  expect(listing.kind).toBe('added')
  await env.DB.prepare(
    `INSERT INTO sticky_notes
      (id, user_id, target_kind, external_url, note, color, slide_title,
       author_handle, created_at, updated_at)
     VALUES ('external', ?, 'external', ?, 'External memo', 'red',
             'External title', 'external-author', 1, 1)`,
  )
    .bind(OWNER_ID, talkUrl)
    .run()
  // This is the first external talk in the isolated database.
  expect(
    await saveExternalCover(env.DB, 1, talkUrl, imageUrl, Date.now()),
  ).toBe(true)

  // Playwright does not intercept the second request after the Worker redirects.
  images = createImageServer()
  images.listen(0, '127.0.0.1')
  await once(images, 'listening')
  const address = images.address()
  if (!address || typeof address === 'string')
    throw new Error('Missing HTTPS port')
  // The cover host resolves to loopback here; on the Internet it is a public
  // site, so Chromium's local-network check does not belong in this test.
  browser = leaveOpeningOut(
    await chromium.launch({
      args: [
        `--host-resolver-rules=MAP covers.example.com:443 127.0.0.1:${address.port}`,
        '--disable-features=LocalNetworkAccessChecks',
      ],
    }),
  )
})

afterAll(async () => {
  await browser?.close()
  if (images?.listening) {
    const closed = once(images, 'close')
    images.close()
    await closed
  }
  await platform.dispose()
})

// The Worker answers the service's own requests; only the cover host goes out,
// to the local HTTPS server that --host-resolver-rules maps it to.
async function openActivity(context: BrowserContext, cookie: string) {
  const page = await context.newPage()
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin === new URL(imageUrl).origin) return route.continue()
    if (url.origin !== TEST_ORIGIN) return route.abort()
    const response = await server.fetch(
      new Request(url, {
        method: route.request().method(),
        headers: { cookie },
        redirect: 'manual',
      }),
      env,
    )
    await route.fulfill({
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: Buffer.from(await response.arrayBuffer()),
    })
  })
  await page.goto(TEST_ORIGIN + '/my/activity')
  return page
}

test('F54-AC5: Given a note on an external slide whose cover is redirected to an HTTPS image, When the activity opens, Then the browser loads it under the served CSP', async () => {
  const context = await browser.newContext({ ignoreHTTPSErrors: true })
  try {
    const page = await openActivity(context, cookie)
    const covers = page.locator('img[src*="/external-talk/"]')
    await expect
      .poll(() =>
        covers.evaluateAll((imgs) =>
          imgs.map((img) => (img as HTMLImageElement).naturalWidth > 0),
        ),
      )
      .toEqual([true])
  } finally {
    await context.close()
  }
})

test('F54-AC5: Given an activity without external slides, When an HTTPS image is added, Then the served CSP blocks it', async () => {
  const context = await browser.newContext({ ignoreHTTPSErrors: true })
  try {
    const page = await openActivity(context, other)
    expect(await page.locator('img[src*="/external-talk/"]').count()).toBe(0)
    const width = await page.evaluate(async (url) => {
      const img = new Image()
      const violation = new Promise<void>((resolve) => {
        document.addEventListener('securitypolicyviolation', (event) => {
          if (
            event.effectiveDirective === 'img-src' &&
            event.disposition === 'enforce' &&
            event.blockedURI === url
          )
            resolve()
        })
      })
      const failed = new Promise<void>((resolve) => {
        img.onerror = () => resolve()
      })
      document.body.appendChild(img)
      img.src = url
      await Promise.all([violation, failed])
      return img.naturalWidth
    }, imageUrl)
    expect(width).toBe(0)
  } finally {
    await context.close()
  }
})
