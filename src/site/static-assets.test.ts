import { drizzle } from 'drizzle-orm/d1'
import { readFile } from 'node:fs/promises'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import { resolvedWorker } from '../test-worker-config'
import server from '../app/routes'
import { uploadFiles } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  resetTables,
  seedDeck,
  seedDeployment,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import fonts from './fonts.generated.json'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const orm = drizzle(db)
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env
/** The first line of the service's own public/styles.css. */
const SERVICE_CSS = (await readFile('public/styles.css', 'utf8')).split('\n')[0]

beforeAll(() => applyMigrations(db))
beforeEach(async () => {
  await resetTables(db)
  await seedDeck(db, 'talk')
})
afterAll(() => platform.dispose())

async function publish(files: Record<string, string>) {
  const id = await seedDeployment(db, 'talk')
  for (const [index, [path, body]] of Object.entries(files).entries()) {
    const key = `deployments/${id}/files/${index}`
    await platform.env.UPLOADS.put(key, body)
    await orm.insert(uploadFiles).values({
      deployment_id: id,
      id: String(index),
      path,
      size: body.length,
      sha256: 'a'.repeat(63) + index,
      media_type: 'text/css',
      object_key: key,
    })
  }
  const owner = await signIn(env)
  const response = await server.fetch(
    new Request(`${TEST_ORIGIN}/api/slides/talk/publication`, {
      method: 'POST',
      headers: {
        Cookie: owner,
        Origin: TEST_ORIGIN,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        action: 'publish',
        deploymentId: id,
        expectedRevision: 0,
      }),
    }),
    env,
  )
  expect(response.status).toBe(200)
  return id
}

const get = (url: string, init?: RequestInit) =>
  server.fetch(new Request(url, init), env)

test('Given the Worker configuration, When assets are read, Then the Worker runs before Static Assets on every host', async () => {
  // Without this, Static Assets answers /styles.css on deployment origins
  // before the Worker can choose the author's file.
  const worker = await resolvedWorker('production')
  expect(worker.assets?.runWorkerFirst).toBe(true)
  expect(worker.env.ASSETS?.type).toBe('assets')
})

test('Given the management host, When a service file is requested, Then Static Assets answers, including HEAD and revalidation', async () => {
  const response = await get(`${TEST_ORIGIN}/styles.css`)
  expect(response.status).toBe(200)
  expect(await response.text()).toContain(SERVICE_CSS)
  const etag = response.headers.get('ETag') ?? ''
  expect(etag).not.toBe('')
  const head = await get(`${TEST_ORIGIN}/styles.css`, { method: 'HEAD' })
  expect(head.status).toBe(200)
  expect(await head.text()).toBe('')
  const revalidated = await get(`${TEST_ORIGIN}/styles.css`, {
    headers: { 'If-None-Match': etag },
  })
  expect(revalidated.status).toBe(304)
})

test('F03-AC222: Given a font file, whose name changes with its content, When a browser asks for it, Then it is kept for a year, and a name that is gone is not found', async () => {
  for (const path of [
    fonts.outfit.file,
    fonts.main[700].file,
    `${fonts.names.folder}/800-4e00.woff2`,
  ]) {
    const response = await get(`${TEST_ORIGIN}/fonts/${path}`)
    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toBe('font/woff2')
    expect(response.headers.get('Cache-Control')).toBe(
      'public, max-age=31536000, immutable',
    )
    // The first bytes of a WOFF2 file.
    const bytes = new Uint8Array(await response.arrayBuffer())
    expect(new TextDecoder().decode(bytes.slice(0, 4))).toBe('wOF2')
  }
  const licence = await get(`${TEST_ORIGIN}/fonts/OFL-Outfit.txt`)
  expect(await licence.text()).toContain('SIL OPEN FONT LICENSE Version 1.1')
  expect(licence.headers.get('Cache-Control')).not.toContain('immutable')
  const gone = await get(`${TEST_ORIGIN}/fonts/outfit.0000000000000000.woff2`)
  expect(gone.status).toBe(404)
  expect(gone.headers.get('Cache-Control')).not.toContain('immutable')
})

test.each([
  ['/favicon.svg', 'image/svg+xml', '<svg'],
  // The head of an ICO with three pictures in it.
  [
    '/favicon.ico',
    /^image\/(?:x-icon|vnd\.microsoft\.icon)$/,
    '\0\0\x01\0\x03',
  ],
  ['/apple-touch-icon.png', 'image/png', '\x89PNG'],
  ['/share-image.png', 'image/png', '\x89PNG'],
])(
  'F03-AC221: Given the management host, When %s is asked for, Then the picture answers under its own type, and a revalidation answers 304',
  async (path, type, start) => {
    const response = await get(`${TEST_ORIGIN}${path}`)
    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toMatch(type)
    const bytes = new Uint8Array(await response.arrayBuffer())
    expect(String.fromCharCode(...bytes.slice(0, start.length))).toBe(start)
    const revalidated = await get(`${TEST_ORIGIN}${path}`, {
      headers: { 'If-None-Match': response.headers.get('ETag') ?? '' },
    })
    expect(revalidated.status).toBe(304)
  },
)

test('Given a deck without /favicon.ico, When its origin is asked for one, Then the service icon is not served there', async () => {
  // Given a published deck that has no icon of its own
  const id = await publish({ 'index.html': 'deck' })
  // When its origin is asked for /favicon.ico, Then it is not found
  const response = await get(`https://d-${id}.content.example/favicon.ico`)
  expect(response.status).toBe(404)
})

test('Given the management host, When no service file matches or the method is not GET, Then the app answers', async () => {
  const top = await get(`${TEST_ORIGIN}/`)
  expect(top.status).toBe(200)
  expect(top.headers.get('X-Frame-Options')).toBe('DENY')
  const post = await get(`${TEST_ORIGIN}/styles.css`, { method: 'POST' })
  expect(post.status).toBe(404)
  expect(await post.text()).not.toContain(SERVICE_CSS)
})

test('Given the static file lookup fails, When the management host is requested, Then the app still answers', async () => {
  const broken = {
    ...env,
    ASSETS: { fetch: () => Promise.reject(new Error('lookup failed')) },
  } as unknown as Env
  const response = await server.fetch(
    new Request(`${TEST_ORIGIN}/terms`),
    broken,
  )
  expect(response.status).toBe(200)
})

test('Given a deck with its own /styles.css, When its origin is requested, Then the author file is served, not the service file', async () => {
  const id = await publish({ 'index.html': 'deck', 'styles.css': 'author' })
  const response = await get(`https://d-${id}.content.example/styles.css`)
  expect(response.status).toBe(200)
  expect(await response.text()).toBe('author')
})

test('Given a deck without /styles.css, When its origin is requested, Then it is not found rather than the service file', async () => {
  const id = await publish({ 'index.html': 'deck' })
  const response = await get(`https://d-${id}.content.example/styles.css`)
  expect(response.status).toBe(404)
  expect(await response.text()).not.toContain(SERVICE_CSS)
})

test('Given the content apex, When a service file is requested, Then it is not found', async () => {
  const response = await get('https://content.example/styles.css')
  expect(response.status).toBe(404)
})
