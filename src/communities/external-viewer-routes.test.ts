import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import { getPlatformProxy } from 'wrangler'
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
import { EXTERNAL_VIEWER_PATH } from './external-viewer'
import { seedCommunity } from './test-communities'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)
const url = 'https://talks.openwebconf.org/presentation/'
const frame = 'https://players.openwebconf.org/presentation/'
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

test('F46-AC30 F46-AC31: Given a published external HTML talk, When its player is opened, Then discovery starts on demand and a hidden row cannot be opened', async () => {
  vi.stubEnv('NODE_ENV', 'production')
  const resolve = vi
    .spyOn(discovery, 'discoverExternalPlayer')
    .mockResolvedValue({ sourceUrl: url, playerUrl: frame })
  try {
    const talk = await addExternalTalk(env.DB, {
      communityId: 1,
      addedBy: OWNER_ID,
      now: 1,
      meetingUrl: 'https://events.openwebconf.org/2026',
      url,
      title: 'Custom deck',
      presenter: '',
      playerUrl: null,
    })
    if (talk.kind !== 'added') throw new Error('Could not list fixture')
    const path = EXTERNAL_VIEWER_PATH + talk.id
    const list = await get('/link/events.openwebconf.org/2026')
    expect(await list.text()).toContain('data-external-player="' + path + '"')
    expect(resolve).not.toHaveBeenCalled()
    const player = await get(path)
    expect(player.status).toBe(200)
    expect(player.headers.get('X-Frame-Options')).toBe('SAMEORIGIN')
    expect(player.headers.get('Content-Security-Policy')).toContain(
      "frame-ancestors 'self'",
    )
    expect(await player.text()).toContain('src="' + frame + '"')
    expect(resolve).toHaveBeenCalledWith(
      url,
      env.PUBLIC_ORIGIN,
      env.CONTENT_ORIGIN,
    )
    resolve.mockResolvedValue({ sourceUrl: url, playerUrl: null })
    const simple = await get(path)
    expect(await simple.text()).toContain('src="' + url + '"')
    await drizzle(env.DB)
      .update(externalTalks)
      .set({ hidden_at: 2 })
      .where(eq(externalTalks.id, talk.id))
    expect((await get(path)).status).toBe(404)
    expect(
      (await get(EXTERNAL_VIEWER_PATH + '99999999999999999999')).status,
    ).toBe(404)
    expect(resolve).toHaveBeenCalledTimes(2)
  } finally {
    resolve.mockRestore()
    vi.unstubAllEnvs()
  }
})
