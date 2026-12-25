import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import server from '../app/routes'
import * as discovery from '../communities/external-oembed-client'
import { addExternalTalk } from '../communities/external-talk-store'
import { seedCommunity } from '../communities/test-communities'
import { externalSlides } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { externalSharePath } from '../external-slides/share-path'
import {
  OWNER_ID,
  seedDeck,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)
const SOURCE = 'https://talks.openwebconf.org/presentation/'
let cookie = ''

beforeAll(async () => {
  await applyMigrations(env.DB)
  cookie = await signIn(env)
  vi.spyOn(discovery, 'discoverExternalPlayer').mockResolvedValue({
    sourceUrl: SOURCE,
    playerUrl: null,
  })
  // Slides kept here, slides of the author on another site, and slides a
  // community lists from another site.
  await seedPublic(env.DB, 'talk', 1, 'Talk')
  await seedDeck(env.DB, 'elsewhere')
  await drizzle(env.DB).insert(externalSlides).values({
    deck_id: 'elsewhere',
    source_url: 'https://example.org/slides',
    normalized_url: 'https://example.org/slides',
    title: 'Elsewhere',
    published_at: 1,
  })
  await seedCommunity(env.DB, {
    id: 1,
    handle: 'conf',
    links: ['https://events.openwebconf.org/'],
  })
  await addExternalTalk(env.DB, {
    communityId: 1,
    addedBy: OWNER_ID,
    now: 1,
    meetingUrl: 'https://events.openwebconf.org/2026',
    url: SOURCE,
    title: 'Listed',
    presenter: '',
    playerUrl: null,
  })
})
afterAll(async () => {
  vi.restoreAllMocks()
  await platform.dispose()
})

/** The addresses the header of a page leads to, for a guest or the author. */
async function headerOf(path: string, as: string) {
  const response = await server.fetch(
    new Request(TEST_ORIGIN + path, { headers: as ? { Cookie: as } : {} }),
    env,
  )
  expect(response.status, path).toBe(200)
  const html = await response.text()
  const header = html.slice(html.indexOf('<header'), html.indexOf('</header>'))
  return [...header.matchAll(/href="([^"]*)"/g)].map(([, to]) => to)
}

test.each(['/', '/help', '/communities', '/@owner', '/@conf', '/contact'])(
  'F03-AC220, F22-AC55: Given the page %s, When a guest and an author open it, Then the header leads to /upload for both',
  async (path) => {
    for (const as of ['', cookie])
      expect(await headerOf(path, as)).toContain('/upload')
  },
)

test.each([
  ['the page to upload itself', '/upload'],
  ['the viewer of slides kept here', '/@owner/talk'],
  [
    'the viewer of the author’s slides on another site',
    externalSharePath('owner', 'https://example.org/slides'),
  ],
  [
    'the viewer of slides a community lists',
    '/view/talks.openwebconf.org/presentation',
  ],
])(
  'F03-AC220: Given %s, When a guest and an author open it, Then the header does not lead to /upload',
  async (_name, path) => {
    for (const as of ['', cookie])
      expect(await headerOf(path, as)).not.toContain('/upload')
  },
)
