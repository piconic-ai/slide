import { afterAll, beforeAll, expect, it } from 'vitest'
import { seedCommunity, seedTalkLink } from '../communities/test-communities'
import { addExternalTalk } from '../communities/external-talk-store'
import { applyMigrations } from '../db/test-migrations'
import {
  OWNER_ID,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { anonymousHome } from '../site/home-cache-routes'
import { getPlatformProxy } from '../test-platform'
import { countRounds } from './test-rounds'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
  WORKER_VERSION: { id: 'build', tag: '', timestamp: '' },
} as unknown as Env
const BOB = '2'
let alice = ''

beforeAll(async () => {
  await applyMigrations(db)
  alice = await signIn(env, 'alice')
  await signIn(env, 'bob', { id: BOB })
  await seedCommunity(db, {
    id: 1,
    handle: 'meetup',
    links: ['https://meet.example/'],
    creator: BOB,
  })
  for (let n = 1; n <= 6; n += 1)
    for (const owner of [OWNER_ID, BOB]) {
      const deckId = `at-${n}-${owner}`
      await seedPublic(db, deckId, n * 100, deckId, owner)
      await seedTalkLink(db, {
        deckId,
        owner,
        url: `https://meet.example/${n}`,
        title: `Meeting ${n}`,
      })
    }
  await addExternalTalk(db, {
    communityId: 1,
    addedBy: BOB,
    now: 900,
    meetingUrl: 'https://meet.example/6',
    url: 'https://slides.example/elsewhere',
    title: 'Elsewhere',
    presenter: '',
    playerUrl: null,
  })
  for (let n = 0; n < 6; n += 1)
    await seedPublic(db, `alone-${n}`, 10 + n, `Alone ${n}`, BOB)
})
afterAll(() => platform.dispose())

const home = (cookie = '') =>
  new Request(TEST_ORIGIN + '/', { headers: { Cookie: cookie } })

/** A Worker's context whose cache keeps what was once made for it. */
function keeping() {
  const kept = new Map<string, Response>()
  const fetch = async (request: Request) => {
    const made =
      kept.get(request.url) ?? (await anonymousHome.fetch(request, env))
    kept.set(request.url, made)
    return made.clone()
  }
  return {
    exports: { AnonymousHome: { fetch } },
    waitUntil() {},
  } as unknown as ExecutionContext
}

// Four of a member's rounds find out who they are.
it('F44-AC48: Given gatherings that the shared cache has, When a visitor or a member opens the top page, Then the visitor waits for D1 once and the member five times', async () => {
  const ctx = keeping()
  await countRounds(env, home(), ctx)
  await countRounds(env, home(alice), ctx)

  const visitor = await countRounds(env, home(), ctx)
  expect(visitor.response.headers.get('X-Home-Cache')).not.toBeNull()
  expect(visitor.rounds).toBe(1)
  const member = await countRounds(env, home(alice), ctx)
  expect(await member.response.text()).toContain('Meeting 6')
  expect(member.rounds).toBeLessThanOrEqual(5)
}, 120_000)

it('F44-AC48: Given gatherings and no shared cache, When a visitor opens the top page, Then they wait for D1 six times at most', async () => {
  const { response, rounds } = await countRounds(env, home())
  expect(await response.text()).toContain('Meeting 6')
  expect(rounds).toBeLessThanOrEqual(6)
}, 120_000)
