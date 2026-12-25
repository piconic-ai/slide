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

/** Contexts of a Worker whose cache keeps what was once made for it. */
function keeping() {
  const kept = new Map<string, Response>()
  return (counted: Env) => {
    const fetch = async (request: Request) => {
      const made =
        kept.get(request.url) ?? (await anonymousHome.fetch(request, counted))
      kept.set(request.url, made)
      return made.clone()
    }
    return {
      exports: { AnonymousHome: { fetch } },
      waitUntil() {},
    } as unknown as ExecutionContext
  }
}

// Four of a member's rounds find out who they are. What the cache does not have
// takes two more than without it: the generation is read before and after.
it('F44-AC48: Given gatherings, When a visitor and a member open the top page twice, Then they wait for D1 8 and 12 times at most while the shared cache has nothing, and then once and 5 times', async () => {
  const contextOf = keeping()
  const open = async (cookie?: string) => {
    const { response, rounds } = await countRounds(env, home(cookie), contextOf)
    expect(await response.text()).toContain('Meeting 6')
    return { rounds, shared: response.headers.has('X-Home-Cache') }
  }
  const visitor = await open()
  expect(visitor.shared).toBe(true)
  expect(visitor.rounds).toBeLessThanOrEqual(8)
  expect((await open(alice)).rounds).toBeLessThanOrEqual(12)

  expect(await open()).toEqual({ rounds: 1, shared: true })
  expect((await open(alice)).rounds).toBeLessThanOrEqual(5)
}, 120_000)

it('F44-AC48: Given gatherings and no shared cache, When a visitor opens the top page, Then they wait for D1 six times at most', async () => {
  const { response, rounds } = await countRounds(env, home())
  expect(await response.text()).toContain('Meeting 6')
  expect(rounds).toBeLessThanOrEqual(6)
}, 120_000)
