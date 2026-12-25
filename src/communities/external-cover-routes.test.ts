import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { externalTalks } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  OWNER_ID,
  TEST_ORIGIN,
  signIn,
  testEnv,
} from '../publication/test-support'
import * as discovery from './external-oembed-client'
import { addExternalTalk } from './external-talk-store'
import { seedCommunity } from './test-communities'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)
const url = 'https://talks.openwebconf.org/presentation/'
const image = 'https://images.openwebconf.org/cover.jpg'
const get = (path: string) => server.fetch(new Request(TEST_ORIGIN + path), env)

beforeAll(async () => {
  await applyMigrations(env.DB)
  await signIn(env)
  await seedCommunity(env.DB, {
    id: 1,
    handle: 'conf',
    links: ['https://events.openwebconf.org/'],
  })
})
afterAll(() => platform.dispose())

test('F46-AC43: a public listing reuses its cached cover URL, and hiding it immediately disables the redirect', async () => {
  const discover = vi
    .spyOn(discovery, 'discoverExternalCover')
    .mockResolvedValue(image)
  try {
    const listing = await addExternalTalk(env.DB, {
      communityId: 1,
      addedBy: OWNER_ID,
      now: 1,
      meetingUrl: 'https://events.openwebconf.org/2026',
      url,
      title: 'Custom deck',
      presenter: '',
      playerUrl: null,
    })
    if (listing.kind !== 'added') throw new Error('Could not list fixture')
    const path = '/covers/external-talk/' + listing.id
    for (let i = 0; i < 2; i++) {
      const response = await get(path)
      expect(response.status).toBe(302)
      expect(response.headers.get('Location')).toBe(image)
      expect(response.headers.get('Cache-Control')).toBe('no-store')
      expect(response.headers.get('Referrer-Policy')).toBe('no-referrer')
    }
    expect(discover).toHaveBeenCalledTimes(1)
    // Expiry refreshes the address; a failed refresh is also cached.
    await drizzle(env.DB)
      .update(externalTalks)
      .set({ cover_expires_at: 0 })
      .where(eq(externalTalks.id, listing.id))
    discover.mockResolvedValue(null)
    expect((await get(path)).status).toBe(404)
    expect((await get(path)).status).toBe(404)
    expect(discover).toHaveBeenCalledTimes(2)
    // Editing a source bypasses the old result even within its TTL.
    const changed = url + 'new'
    await drizzle(env.DB)
      .update(externalTalks)
      .set({ url: changed })
      .where(eq(externalTalks.id, listing.id))
    discover.mockResolvedValue(image)
    expect((await get(path)).headers.get('Location')).toBe(image)
    expect(discover).toHaveBeenLastCalledWith(changed, [
      env.PUBLIC_ORIGIN,
      env.CONTENT_ORIGIN,
      env.OPERATOR_ORIGIN,
    ])
    await drizzle(env.DB)
      .update(externalTalks)
      .set({ hidden_at: 2 })
      .where(eq(externalTalks.id, listing.id))
    expect((await get(path)).status).toBe(404)
    expect(discover).toHaveBeenCalledTimes(3)
  } finally {
    discover.mockRestore()
  }
})

test('F46-AC43: Given a listed slide at an HTTP address, When its cover is asked for, Then the HTTPS image its page names is given, and an HTTP one is not', async () => {
  const address = 'http://talks.openwebconf.org/plain/'
  const discover = vi
    .spyOn(discovery, 'discoverExternalCover')
    .mockResolvedValue(image)
  try {
    const listing = await addExternalTalk(env.DB, {
      communityId: 1,
      addedBy: OWNER_ID,
      now: 1,
      meetingUrl: 'https://events.openwebconf.org/2026',
      url: address,
      title: 'Plain deck',
      presenter: '',
      playerUrl: null,
    })
    if (listing.kind !== 'added') throw new Error('Could not list fixture')
    const path = '/covers/external-talk/' + listing.id

    expect((await get(path)).headers.get('Location')).toBe(image)
    expect(discover).toHaveBeenCalledWith(address, expect.anything())

    await drizzle(env.DB)
      .update(externalTalks)
      .set({ cover_image_url: image.replace('https:', 'http:') })
      .where(eq(externalTalks.id, listing.id))
    expect((await get(path)).status).toBe(404)
  } finally {
    discover.mockRestore()
  }
})
