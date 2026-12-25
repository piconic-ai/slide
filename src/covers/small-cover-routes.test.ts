import { drizzle } from 'drizzle-orm/d1'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import server from '../app/routes'
import { decks, deployments, uploadFiles } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { png } from '../profile/test-picture'
import {
  resetTables,
  seedDeployment,
  seedPublic,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'
import { takeSmallCover } from './small-cover-routes'
import { smallCoverName } from './small-cover'
import { smallCoverPath } from './small-cover-path'
import { shotUrl } from './shot'
import { pictureIn, slidePicture } from './test-slide-picture'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const orm = drizzle(db)
const { IMAGES } = platform.env

let slide: Uint8Array<ArrayBuffer>
beforeAll(async () => {
  await applyMigrations(db)
  slide = await slidePicture(IMAGES)
})
beforeEach(() => resetTables(db))
afterAll(() => platform.dispose())

function envWith(shoot: () => Response, images: Env['IMAGES'] = IMAGES) {
  const asked = vi.fn(shoot)
  const env = {
    ...testEnv(platform.env),
    CONTENT_ORIGIN: 'https://content.example',
    IMAGES: images,
    BROWSER: { shoot: async () => asked() },
  } as unknown as Env
  return { env, asked }
}
const picture = () =>
  new Response(slide, { headers: { 'Content-Type': 'image/jpeg' } })
const get = (env: Env, path: string, init?: RequestInit) =>
  server.fetch(new Request(TEST_ORIGIN + path, init), env)
const sizeOf = (response: Response) => pictureIn(IMAGES, response)

/** Makes one of the deck's own files its cover. */
async function nameCover(deployment: string, path: string, bytes?: Uint8Array) {
  const key = `${deployment}/${path}`
  if (bytes) await platform.env.UPLOADS.put(key, bytes)
  await orm
    .update(deployments)
    .set({ cover_path: path })
    .where(eq(deployments.id, deployment))
  if (bytes)
    await orm.insert(uploadFiles).values({
      id: crypto.randomUUID(),
      deployment_id: deployment,
      path,
      size: bytes.length,
      sha256: 'a'.repeat(64),
      media_type: 'image/png',
      object_key: key,
    })
}

test.each([
  [480, 270],
  [960, 540],
] as const)(
  'F44-AC52: Given a public slide, When its cover %i wide is asked for, Then the first slide comes at that width, as a WebP a list can load by the dozen',
  async (width, height) => {
    const id = await seedPublic(db, 'talk', 100, 'Talk')
    const { env } = envWith(picture)

    const response = await get(
      env,
      smallCoverPath({ kind: 'deployment', id }, width),
    )

    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toBe('image/webp')
    expect(response.headers.get('Cache-Control')).toBe('no-cache')
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(await sizeOf(response)).toEqual(['image/webp', width, height])
  },
)

test('F44-AC53: Given 58 slides, every fourth with words over a photograph, When their covers are made small, Then they are at most 1 MB together', async () => {
  const id = await seedPublic(db, 'talk', 100, 'Talk')
  const bytesOf = async (cover: Uint8Array<ArrayBuffer>) => {
    const { env } = envWith(() => new Response(cover))
    const small = await get(
      env,
      smallCoverPath({ kind: 'deployment', id }, 480),
    )
    expect(small.headers.get('Content-Type')).toBe('image/webp')
    return (await small.arrayBuffer()).byteLength
  }

  const plain = await bytesOf(slide)
  const photograph = await bytesOf(await slidePicture(IMAGES, 'photograph'))

  expect(photograph).toBeGreaterThan(plain)
  expect(44 * plain + 14 * photograph).toBeLessThanOrEqual(1024 * 1024)
})

test('F44-AC52: Given a slide that names its own image, When its small cover is asked for, Then that image comes, no wider than it is, and no browser is started', async () => {
  const id = await seedPublic(db, 'talk', 100, 'Talk')
  await nameCover(id, 'img/cover 1.png', png(300, 200))
  const { env, asked } = envWith(picture)

  const response = await get(
    env,
    smallCoverPath({ kind: 'deployment', id }, 480),
  )

  expect(response.status).toBe(200)
  expect(await sizeOf(response)).toEqual(['image/webp', 300, 200])
  expect(asked).not.toHaveBeenCalled()
})

test('Given a small cover a reader holds, When it is asked for again, Then 304 comes and nothing is made, while the other width is another image', async () => {
  const id = await seedPublic(db, 'talk', 100, 'Talk')
  const { env, asked } = envWith(picture)
  const etag = (
    await get(env, smallCoverPath({ kind: 'deployment', id }, 480))
  ).headers.get('ETag')!
  asked.mockClear()

  const again = { headers: { 'If-None-Match': etag } }
  expect(
    (await get(env, smallCoverPath({ kind: 'deployment', id }, 480), again))
      .status,
  ).toBe(304)
  const head = await get(env, smallCoverPath({ kind: 'deployment', id }, 480), {
    method: 'HEAD',
  })
  expect([head.status, head.headers.get('ETag')]).toEqual([200, etag])
  expect(asked).not.toHaveBeenCalled()

  expect(
    (await get(env, smallCoverPath({ kind: 'deployment', id }, 960), again))
      .status,
  ).toBe(200)
})

const hosted = (id: string) => `/covers/${id}.jpg`
test.each([
  [
    'the month’s allowance is used up',
    async () => {},
    { error: '9422: transformations limit reached' },
    hosted,
  ],
  [
    'its image is a drawing',
    (id: string) =>
      nameCover(id, 'cover.svg', new TextEncoder().encode('<svg/>')),
    null,
    (id: string) => `https://d-${id}.content.example/cover.svg`,
  ],
  [
    'it names an image it does not have',
    (id: string) => nameCover(id, 'gone.png'),
    null,
    (id: string) => `https://d-${id}.content.example/gone.png`,
  ],
] as const)(
  'F44-AC54: Given a public slide of which %s, When its small cover is asked for, Then the reader is led to the cover as it is, and nothing keeps that',
  async (_name, prepare, failure, itself) => {
    const id = await seedPublic(db, 'talk', 100, 'Talk')
    await prepare(id)
    const refusing = {
      input: () => {
        throw new Error(failure?.error)
      },
    } as unknown as Env['IMAGES']
    const { env } = envWith(picture, failure ? refusing : IMAGES)
    vi.spyOn(console, 'warn').mockImplementation(() => {})

    const response = await get(
      env,
      smallCoverPath({ kind: 'deployment', id }, 480),
    )

    expect(response.status).toBe(302)
    expect(response.headers.get('Location')).toBe(itself(id))
    expect(response.headers.get('Cache-Control')).toBe('no-store')
  },
)

test('F44-AC54: Given a slide the browser could not take yet, When its small cover is asked for, Then the answer says when to come back, as that of the cover does, and the browser runs no more for it', async () => {
  const id = await seedPublic(db, 'talk', 100, 'Talk')
  const { env, asked } = envWith(() => new Response(null))
  const said = async (path: string) => {
    asked.mockClear()
    const { status, headers } = await get(env, path)
    return {
      status,
      retry: headers.get('Retry-After'),
      cache: headers.get('Cache-Control'),
      runs: asked.mock.calls.length,
    }
  }

  const small = await said(smallCoverPath({ kind: 'deployment', id }, 480))

  expect(small).toMatchObject({ status: 503, retry: '60', cache: 'no-store' })
  expect(small).toEqual(await said(hosted(id)))
})

test('Given an image that lies in the storage, When its small cover is asked for, Then nothing of the answer says where', async () => {
  const id = await seedPublic(db, 'talk', 100, 'Talk')
  await nameCover(id, 'img/cover.png', png(300, 200))
  const { env } = envWith(picture)

  const { headers } = await get(
    env,
    smallCoverPath({ kind: 'deployment', id }, 480),
    {
      method: 'HEAD',
    },
  )

  expect(headers.get('ETag')).toMatch(/^W\/"s1\/480\/[0-9a-f]{64}"$/)
  expect([...headers].join()).not.toContain('cover.png')
})

test.each([
  ['stopped', async () => ({ public_deployment_id: null, paused_at: 200 })],
  [
    'hidden by an operator',
    async () => ({ hidden_at: 200, hidden_reason: 'abuse' as const }),
  ],
  [
    'replaced by a new version',
    async () => ({ public_deployment_id: await seedDeployment(db, 'talk') }),
  ],
])(
  'F44-AC55: Given a slide that was %s, When its small cover is asked for, with or without the copy a reader holds, Then it is not found and nothing is made',
  async (_name, change) => {
    const id = await seedPublic(db, 'talk', 100, 'Talk')
    const { env, asked } = envWith(picture)
    const etag = (
      await get(env, smallCoverPath({ kind: 'deployment', id }, 480))
    ).headers.get('ETag')!
    asked.mockClear()
    await orm
      .update(decks)
      .set(await change())
      .where(eq(decks.id, 'talk'))

    for (const init of [{}, { headers: { 'If-None-Match': etag } }]) {
      const response = await get(
        env,
        smallCoverPath({ kind: 'deployment', id }, 480),
        init,
      )
      expect(response.status).toBe(404)
      expect(response.headers.get('Cache-Control')).toBe('no-store')
    }
    expect(asked).not.toHaveBeenCalled()
  },
)

test.each(['/covers/small/100/x.webp', '/covers/small/480/talk.webp'])(
  'Given %s, which names no small cover, When it is asked for, Then it is not found',
  async (path) => {
    expect((await get(envWith(picture).env, path)).status).toBe(404)
  },
)

test('Given the internal cache, When a cover is made small, Then the cover itself is asked of its own cache, and the small one may be kept for good under the deployment’s tag', async () => {
  const id = await seedPublic(db, 'talk', 100, 'Talk')
  const { env, asked } = envWith(picture)
  const source = shotUrl({ kind: 'cover', deploymentId: id })
  const shots = vi.fn(
    async (request: Request) =>
      new Response(request.url === source ? slide : null, {
        status: request.url === source ? 200 : 404,
      }),
  )

  const small = await takeSmallCover(
    env,
    { CoverShots: { fetch: shots } },
    new Request((await smallCoverName(source, 480)).url),
    () => {},
  )

  expect(small.status).toBe(200)
  expect(small.headers.get('Cache-Control')).toBe(
    'public, max-age=31536000, immutable',
  )
  expect(small.headers.get('Cache-Tag')).toBe(`deployment-${id}`)
  expect(shots).toHaveBeenCalledOnce()
  expect(asked).not.toHaveBeenCalled()
})

test.each([
  ['the month’s allowance is used up', { code: 9422 }, 'public, max-age=3600'],
  ['the binding does not read it', { code: 9520 }, 'public, max-age=3600'],
  ['the binding failed inside', { code: 9523 }, 'public, max-age=60'],
  ['something else failed', {}, 'public, max-age=60'],
])(
  'F44-AC54: Given the internal cache and a cover that could not be made small as %s, When that is answered, Then it is remembered only as long as it stays so',
  async (_name, failure, control) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const images = {
      input: () => {
        throw Object.assign(new Error('refused'), failure)
      },
    } as unknown as Env['IMAGES']
    const source = shotUrl({
      kind: 'cover',
      deploymentId: await seedPublic(db, 'talk', 100, 'Talk'),
    })

    const answer = await takeSmallCover(
      envWith(picture, images).env,
      {},
      new Request((await smallCoverName(source, 480)).url),
      () => {},
    )

    expect(answer.status).toBe(404)
    expect(answer.headers.get('Cache-Control')).toBe(control)
  },
)

test('Given a cover that is not there yet, When the small one is asked of the internal cache, Then what the cache of covers said is given back and kept only there', async () => {
  const source = shotUrl({
    kind: 'cover',
    deploymentId: await seedPublic(db, 'talk', 100, 'Talk'),
  })
  const failed = new Response(null, {
    status: 503,
    headers: { 'Cache-Control': 'public, max-age=60', 'Retry-After': '60' },
  })

  const answer = await takeSmallCover(
    envWith(picture).env,
    { CoverShots: { fetch: async () => failed } },
    new Request((await smallCoverName(source, 480)).url),
    () => {},
  )

  expect(answer.status).toBe(503)
  expect(answer.headers.get('Retry-After')).toBe('60')
  expect(answer.headers.get('Cache-Control')).toBe('no-store')
})

test('Given the cache of covers breaks off, When a small one is asked of the internal cache, Then that is answered and kept by nothing', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  const source = shotUrl({
    kind: 'cover',
    deploymentId: await seedPublic(db, 'talk', 100, 'Talk'),
  })

  const answer = await takeSmallCover(
    envWith(picture).env,
    { CoverShots: { fetch: () => Promise.reject(new Error('gone')) } },
    new Request((await smallCoverName(source, 480)).url),
    () => {},
  )

  expect(answer.status).toBe(502)
  expect(answer.headers.get('Cache-Control')).toBe('no-store')
})

test('F47-AC60: Given an internal URL whose cover lies on a host the service may not ask, When it is asked for, Then nothing is read', async () => {
  const { env } = envWith(picture)
  const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue('asked')
  try {
    for (const host of ['10.0.0.1', 'a.internal']) {
      const { url } = await smallCoverName(`https://${host}/a.png`, 480)
      const small = await takeSmallCover(env, {}, new Request(url), () => {})
      expect(small.status).toBe(404)
    }
    expect(fetch).not.toHaveBeenCalled()
  } finally {
    fetch.mockRestore()
  }
})
