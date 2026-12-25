import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import server from '../app/routes'
import * as outside from '../communities/external-oembed-client'
import { addExternalTalk } from '../communities/external-talk-store'
import { seedCommunity } from '../communities/test-communities'
import { externalTalks } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  OWNER_ID,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'
import { takeSmallCover } from './small-cover-routes'
import { outsideCoverName } from './small-cover'
import { pictureIn, slidePicture } from './test-slide-picture'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)
const { IMAGES } = platform.env
const IMAGE = 'https://images.openwebconf.org/cover.jpg'
const discover = vi.spyOn(outside, 'discoverExternalCover')
const read = vi.spyOn(outside, 'readExternalImage')
let slide: Uint8Array<ArrayBuffer>
let id = 0

beforeAll(async () => {
  await applyMigrations(env.DB)
  slide = await slidePicture(IMAGES)
  await signIn(env)
  await seedCommunity(env.DB, {
    id: 1,
    handle: 'conf',
    links: ['https://events.openwebconf.org/'],
  })
})
beforeEach(async () => {
  await drizzle(env.DB).delete(externalTalks)
  const talk = await addExternalTalk(env.DB, {
    communityId: 1,
    addedBy: OWNER_ID,
    now: 1,
    meetingUrl: 'https://events.openwebconf.org/2026',
    url: 'https://talks.openwebconf.org/presentation/',
    title: 'Listed',
    presenter: '',
    playerUrl: null,
  })
  if (talk.kind !== 'added') throw new Error('Could not list fixture')
  id = talk.id
  discover.mockReset().mockResolvedValue(IMAGE)
  read.mockReset().mockImplementation(async () => slide)
})
afterAll(() => platform.dispose())

const get = (path: string, init?: RequestInit) =>
  server.fetch(new Request(TEST_ORIGIN + path, init), env)
const small = (width: number | string = 480) =>
  `/covers/small/${width}/external-talk/${id}`

test('F44-AC52: Given a slide listed from another site, When its small cover is asked for, Then the image its page names comes at that width from this site', async () => {
  const response = await get(small())

  expect(response.status).toBe(200)
  expect(response.headers.get('Content-Type')).toBe('image/webp')
  expect(response.headers.get('Cache-Control')).toBe('no-cache')
  expect(response.headers.get('ETag')).not.toContain('openwebconf')
  expect(await pictureIn(IMAGES, response)).toEqual(['image/webp', 480, 270])
  expect(read).toHaveBeenCalledWith(IMAGE, [
    env.PUBLIC_ORIGIN,
    env.CONTENT_ORIGIN,
    env.OPERATOR_ORIGIN,
  ])
})

test('Given a small cover a reader holds, When it is asked for again, Then 304 comes and the other site is not asked', async () => {
  const etag = (await get(small())).headers.get('ETag')!
  read.mockClear()
  discover.mockClear()

  const again = { headers: { 'If-None-Match': etag } }
  expect((await get(small(), again)).status).toBe(304)
  expect((await get(small(), { method: 'HEAD' })).status).toBe(200)
  expect(read).not.toHaveBeenCalled()
  expect(discover).not.toHaveBeenCalled()
})

test.each([
  ['cannot be read', async () => null],
  [
    'is a drawing',
    async () => Uint8Array.from(new TextEncoder().encode('<svg/>')),
  ],
])(
  'F44-AC54: Given a listed slide whose image %s, When its small cover is asked for, Then the reader is led to the image itself, which is not told where they came from',
  async (_name, answer) => {
    read.mockImplementation(answer)

    const response = await get(small())

    expect(response.status).toBe(302)
    expect(response.headers.get('Location')).toBe(IMAGE)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(response.headers.get('Referrer-Policy')).toBe('no-referrer')
  },
)

test('F44-AC54: Given a listed slide whose page names no image, When its small cover is asked for, Then there is none, as for the one that is not made small', async () => {
  discover.mockResolvedValue(null)
  expect((await get(small())).status).toBe(404)
  expect((await get(`/covers/external-talk/${id}`)).status).toBe(404)
  expect(read).not.toHaveBeenCalled()
})

test('F44-AC55: Given a listed slide that an operator hid, When its small cover is asked for, with or without a copy at hand, Then it is not found and the other site is not asked', async () => {
  const etag = (await get(small())).headers.get('ETag')!
  read.mockClear()
  discover.mockClear()
  await drizzle(env.DB)
    .update(externalTalks)
    .set({ hidden_at: 2, cover_expires_at: 0 })
    .where(eq(externalTalks.id, id))

  for (const init of [{}, { headers: { 'If-None-Match': etag } }])
    expect((await get(small(), init)).status).toBe(404)
  expect(read).not.toHaveBeenCalled()
  expect(discover).not.toHaveBeenCalled()
})

test('Given a width that is not made, or a number that is none, When a small cover is asked for, Then it is not found', async () => {
  expect((await get(small(481))).status).toBe(404)
  expect((await get('/covers/small/480/external-talk/0')).status).toBe(404)
  expect(read).not.toHaveBeenCalled()
})

test('Given the internal cache, When an image of another site is made small, Then the answer may be kept for a week, and for an hour when the image could not be read', async () => {
  const { url } = await outsideCoverName(IMAGE, 480, Date.now())
  const take = () => takeSmallCover(env, {}, new Request(url), () => {})

  expect((await take()).headers.get('Cache-Control')).toBe(
    'public, max-age=604800',
  )
  read.mockResolvedValue(null)
  expect((await take()).headers.get('Cache-Control')).toBe(
    'public, max-age=3600',
  )
})
