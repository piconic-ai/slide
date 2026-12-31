import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { counting } from '../cost/test-counting'
import { keepCover } from '../covers/test-kept-cover'
import { applyMigrations } from '../db/test-migrations'
import { noticeCache } from '../maintenance/notice-middleware'
import { clearNotice, saveNotice } from '../maintenance/notice-store'
import {
  OWNER_ID,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { anonymousHome } from './home-cache-routes'
import { readHomeGeneration } from './home-generation-store'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = {
  ...testEnv(platform.env),
  WORKER_VERSION: { id: 'build-one', tag: '', timestamp: '' },
}
beforeAll(async () => {
  await applyMigrations(env.DB)
  await signIn(env)
  await seedPublic(env.DB, 'first', 10, 'First deck')
})
afterAll(() => platform.dispose())

// The named entrypoint handler uses real local D1 and Assets. This local transport models the
// HTTP cache between the gateway and the entrypoint and records every MISS.
function transport(bindings: Env = env) {
  const kept = new Map<string, { body: string; headers: Headers }>()
  const requests: Request[] = []
  let misses = 0
  const fetch = async (request: Request) => {
    requests.push(request)
    let cached = kept.get(request.url)
    const hit = Boolean(cached)
    if (!cached) {
      misses++
      const response = await anonymousHome.fetch(request, bindings)
      if (response.status !== 200) return response
      expect(response.headers.get('Cache-Control')).toContain('public')
      expect(response.headers.has('Set-Cookie')).toBe(false)
      cached = { body: await response.text(), headers: response.headers }
      kept.set(request.url, cached)
    }
    const headers = new Headers(cached.headers)
    headers.set('Cf-Cache-Status', hit ? 'HIT' : 'MISS')
    return new Response(cached.body, { headers })
  }
  const ctx = {
    exports: { AnonymousHome: { fetch } },
    waitUntil() {},
  } as unknown as ExecutionContext
  function get(
    path = '/',
    init: RequestInit = {},
    overrides: Partial<Env> = {},
  ) {
    return server.fetch(
      new Request(TEST_ORIGIN + path, init),
      { ...bindings, ...overrides },
      ctx,
    )
  }
  return {
    get,
    /** What was asked of the cache, but for the slides that members share. */
    get requests() {
      return requests.filter(({ url }) => !url.endsWith('/lists'))
    },
    get lists() {
      return requests.filter(({ url }) => url.endsWith('/lists'))
    },
    get misses() {
      return misses
    },
  }
}

test('Given a shared visitor home, when another visitor requests its language or validates with HEAD, then only the current generation is read on a hit', async () => {
  const counted = counting(env)
  try {
    const cache = transport(counted.env)
    const first = await cache.get()
    expect(first.headers.get('X-Home-Cache')).toBe('MISS')
    expect(await first.text()).toContain('/@owner/first')
    const missQueries = counted.usage.d1Queries
    counted.reset()
    const second = await cache.get('/', { headers: { Cookie: 'language=ja' } })
    expect(second.headers.get('X-Home-Cache')).toBe('HIT')
    expect(await second.text()).toContain('/@owner/first')
    expect(counted.log).toHaveLength(1)
    expect(counted.log[0]?.sql).toContain('public_home_generation')
    expect(missQueries).toBeGreaterThan(counted.usage.d1Queries)
    expect(cache.misses).toBe(1)
    expect(
      cache.requests.every(
        (req) => req.method === 'GET' && [...req.headers].length === 0,
      ),
    ).toBe(true)
    const tag = first.headers.get('ETag')!
    for (const method of ['GET', 'HEAD']) {
      const response = await cache.get('/', {
        method,
        headers: { 'If-None-Match': tag },
      })
      expect(response.status).toBe(304)
      expect(await response.text()).toBe('')
      expect(response.headers.get('Vary')).toContain('Cookie')
      expect(response.headers.get('Cache-Control')).toContain('no-cache')
    }
    const head = await cache.get('/', { method: 'HEAD' })
    expect(head.status).toBe(200)
    expect(await head.text()).toBe('')
    const en = await cache.get('/', {
      headers: { 'Accept-Language': 'en', 'If-None-Match': tag },
    })
    expect(en.status).toBe(200)
    expect(en.headers.get('ETag')).not.toBe(tag)
    expect(await en.text()).toContain('<html lang="en">')
    expect(cache.misses).toBe(2)
    expect(
      (await cache.get(new URL(cache.requests[0]!.url).pathname)).status,
    ).toBe(404)
  } finally {
    counted.restore()
  }
})

test('F03-AC251: Given a visitor who gets the page that all visitors share, When it is made and when it is there already, Then its way to the other language is one that they can follow, and back', async () => {
  const cache = transport()
  for (const kept of ['MISS', 'HIT']) {
    const page = await cache.get()
    expect(page.headers.get('X-Home-Cache')).toBe(kept)
    const header = (await page.text()).split('</header>')[0]!
    const links = [...header.matchAll(/href="([^"]*)" lang="[a-z]+" hreflang/g)]
    // In the header, and in the menu of who is signed in.
    expect(links.map(([, to]) => to)).toEqual(['/?lang=en', '/?lang=en'])
  }
  const english = await cache.get('/?lang=en')
  expect(english.status).toBe(200)
  const header = (await english.text()).split('</header>')[0]
  expect(header).toContain('href="/?lang=ja"')
})

test('Given a deployment with a fresh build ID, when the visitor sends the previous validator, then the new HTML uses a different key and validator', async () => {
  const previous = transport()
  const first = await previous.get()
  const updated = transport({
    ...env,
    WORKER_VERSION: { ...env.WORKER_VERSION, id: 'build-two' },
  })
  const response = await updated.get('/', {
    headers: { 'If-None-Match': first.headers.get('ETag')! },
  })
  expect(response.status).toBe(200)
  expect(response.headers.get('ETag')).not.toBe(first.headers.get('ETag'))
  expect(updated.requests[0]!.url).not.toBe(previous.requests[0]!.url)
  expect(await response.text()).toContain('/@owner/first')
})

test('Given anonymous HTML, when a request carries session or authorization data, a language switch, or a preview query, then the gateway bypasses sharing and rejects its old validator', async () => {
  const cache = transport()
  const tag = (await cache.get()).headers.get('ETag')!
  for (const [path, headers] of [
    ['/', { Cookie: await signIn(env) }],
    ['/', { Cookie: 'preview=1' }],
    ['/', { Authorization: 'Bearer private' }],
    ['/?lang=en', {}],
    ['/?preview=1', {}],
  ] as [string, Record<string, string>][]) {
    const response = await cache.get(path, {
      headers: { ...headers, 'If-None-Match': tag },
    })
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toContain('private, no-cache')
    expect(response.headers.has('ETag')).toBe(false)
    if (path.includes('lang=en'))
      expect(response.headers.has('Set-Cookie')).toBe(true)
  }
  expect(cache.requests).toHaveLength(1)
  const logout = await cache.get()
  expect(logout.headers.get('X-Home-Cache')).toBe('HIT')
})

test('Given a shared visitor page, when two readers with different mute settings sign in and leave, then only anonymous requests reuse that page', async () => {
  // They register first: a new person is on the page (F44-AC46).
  const quiet = await signIn(env, 'quiet-reader', { id: 'u09-quiet' })
  const other = await signIn(env, 'other-reader', { id: 'u09-other' })
  const cache = transport()
  const visitor = await cache.get()
  const tag = visitor.headers.get('ETag')!
  await env.DB.prepare(
    'INSERT INTO mutes(muter_user_id, muted_user_id, created_at) VALUES(?,?,1)',
  )
    .bind('u09-quiet', OWNER_ID)
    .run()
  for (const [cookie, visible] of [
    [quiet, false],
    [other, true],
  ] as const) {
    const response = await cache.get('/', {
      headers: { Cookie: cookie, 'If-None-Match': tag },
    })
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toContain('private, no-cache')
    expect(response.headers.has('ETag')).toBe(false)
    expect((await response.text()).includes('/@owner/first')).toBe(visible)
  }
  expect(cache.requests).toHaveLength(1)
  const logout = await cache.get()
  expect(logout.headers.get('X-Home-Cache')).toBe('HIT')
  expect(await logout.text()).toContain('/@owner/first')
})

test.each(['mutes', 'blocks'] as const)(
  'F44-AC50: Given members who hide nobody and one with %s, when they open the page, then the first share the slides that were read once, and the last has slides of their own',
  async (hiding) => {
    const counted = counting(env)
    try {
      const cache = transport(counted.env)
      const members = await Promise.all(
        ['one', 'two', 'hiding'].map((name) =>
          signIn(env, `${hiding}-${name}`, { id: `${hiding}-${name}` }),
        ),
      )
      const [by, whom] =
        hiding === 'mutes'
          ? ['muter_user_id', 'muted_user_id']
          : ['blocker_user_id', 'blocked_user_id']
      await env.DB.prepare(
        `INSERT INTO ${hiding}(${by}, ${whom}, created_at) VALUES(?,?,1)`,
      )
        .bind(`${hiding}-hiding`, OWNER_ID)
        .run()
      const open = async (cookie: string) => {
        counted.reset()
        const response = await cache.get('/', { headers: { Cookie: cookie } })
        expect(response.status).toBe(200)
        expect(response.headers.get('Cache-Control')).toContain('private')
        return {
          shows: (await response.text()).includes('/@owner/first'),
          lists: counted.log.filter(({ sql }) => sql.includes('deployments')),
        }
      }

      expect((await open(members[0]!)).shows).toBe(true)
      expect(cache.misses).toBe(1)
      const second = await open(members[1]!)
      expect(second.shows).toBe(true)
      expect(second.lists).toEqual([])
      const own = await open(members[2]!)
      expect(own.shows).toBe(false)
      expect(own.lists.length).toBeGreaterThan(0)
      expect(cache.misses).toBe(1)
      // The last is not among those who asked for the shared ones.
      expect(cache.lists).toHaveLength(2)
      expect(cache.requests).toEqual([])
      expect(new Set(cache.lists.map(({ url }) => url)).size).toBe(1)
      // The way there is not public.
      expect(
        (await cache.get(new URL(cache.lists[0]!.url).pathname)).status,
      ).toBe(404)
    } finally {
      counted.restore()
    }
  },
)

test.each(['{}', '{"posters":[{}],"next":null,"slides":[]}', '{"posters":['])(
  'F44-AC48: Given a cache that answers %s for the slides, when a member opens the page, then the slides are read for them',
  async (kept) => {
    const member = await signIn(env, 'careful', { id: 'careful' })
    const response = await server.fetch(
      new Request(TEST_ORIGIN + '/', { headers: { Cookie: member } }),
      env,
      {
        exports: { AnonymousHome: { fetch: async () => new Response(kept) } },
        waitUntil() {},
      } as unknown as ExecutionContext,
    )
    expect(response.status).toBe(200)
    expect(await response.text()).toContain('/@owner/first')
  },
)

test('Given a cached deck, when its publication is withdrawn, then an old ETag and a stale internal request cannot return the deck', async () => {
  const cache = transport()
  await seedPublic(env.DB, 'removed', 30, 'Removed deck')
  const before = await cache.get()
  const tag = before.headers.get('ETag')!
  expect(await before.text()).toContain('/@owner/removed')
  const old = cache.requests[0]!
  await env.DB.prepare("UPDATE decks SET hidden_at=10 WHERE id='removed'").run()
  const stale = await anonymousHome.fetch(old, env)
  expect(stale.status).toBe(409)
  expect(stale.headers.get('Cache-Control')).toBe('no-store')
  const response = await cache.get('/', { headers: { 'If-None-Match': tag } })
  expect(response.status).toBe(200)
  expect(response.headers.get('ETag')).not.toBe(tag)
  expect(await response.text()).not.toContain('/@owner/removed')
})

test('F50-AC300: Given the English page that visitors share, when the cover of a slide is kept in English, then the next visitor has it from the start, and those after them share that page', async () => {
  const id = await seedPublic(env.DB, 'covered', 20, '表紙')
  const cache = transport({
    ...env,
    CONTENT_ORIGIN: 'https://content.example',
    TRANSLATED_COVER_SHOTS: 'on',
    TRANSLATION_LIMITS: {
      uncheckedSentencesAccepted: true,
      monthlyBudgetUnits: 1000,
      authorMonthlyBudgetUnits: 1000,
      unitsPerMillionChars: 100,
      authorWindowSeconds: 3600,
      authorPagesPerWindow: 100,
      maxSentences: 50,
      maxSentenceChars: 200,
      maxTotalChars: 2000,
    },
  } as unknown as Env)
  const visit = async () => {
    const page = await cache.get('/', { headers: { 'Accept-Language': 'en' } })
    const html = await page.text()
    const covers = html.matchAll(/ src="(\/covers\/small\/480\/[^"]*)"/g)
    const cover = [...covers].map(([, src]) => src).find((s) => s?.includes(id))
    return [page.headers.get('X-Home-Cache'), cover]
  }
  const own = `/covers/small/480/${id}.webp`
  const english = `/covers/small/480/en/${id}.webp`
  expect(await visit()).toEqual(['MISS', own])
  expect(await visit()).toEqual(['HIT', own])
  await keepCover(env, 'covered', id, 'en')
  expect(await visit()).toEqual(['MISS', english])
  expect(await visit()).toEqual(['HIT', english])
})

test('Given a public page kept in the cache, when maintenance or an announcement starts and ends, then those responses are never read from the shared cache', async () => {
  const cache = transport()
  const tag = (await cache.get()).headers.get('ETag')!
  const now = Math.floor(Date.now() / 1000)
  await saveNotice(
    env.DB,
    { startsAt: now + 100, endsAt: now + 200, reason: 'update' },
    now,
  )
  noticeCache.forget()
  try {
    const band = await cache.get('/', { headers: { 'If-None-Match': tag } })
    expect(band.status).toBe(200)
    expect(band.headers.has('ETag')).toBe(false)
    expect(await band.text()).toContain('maintenance-band')
    const held = await cache.get('/', {}, { MAINTENANCE: 'on' })
    expect(held.status).toBe(503)
    expect(cache.requests).toHaveLength(1)
  } finally {
    await clearNotice(env.DB)
    noticeCache.forget()
  }
  expect((await cache.get()).headers.get('X-Home-Cache')).toBe('HIT')
})

test('Given a missing generation or a response from the wrong build, when opening the public home, then only fresh public cards are used', async () => {
  const generation = await readHomeGeneration(env.DB)
  const cache = transport()
  const wrong = await cache.get(
    '/',
    {},
    { WORKER_VERSION: { ...env.WORKER_VERSION, id: 'build-two' } },
  )
  expect(wrong.headers.has('X-Home-Cache')).toBe(false)
  expect(await wrong.text()).toContain('/@owner/first')
  const saved = await env.DB.prepare(
    'SELECT * FROM public_home_generation WHERE id=1',
  ).first<{ sequence: number; token: string }>()
  await env.DB.prepare('DELETE FROM public_home_generation WHERE id=1').run()
  try {
    const response = await cache.get()
    expect(response.status).toBe(200)
    expect(response.headers.has('X-Home-Cache')).toBe(false)
    expect(cache.requests).toHaveLength(1)
  } finally {
    await env.DB.prepare(
      'INSERT INTO public_home_generation(id,sequence,token) VALUES(1,?,?)',
    )
      .bind(saved!.sequence, saved!.token)
      .run()
  }
  expect(await readHomeGeneration(env.DB)).toBe(generation)
})

test('Given a withdrawal after the card query but before rendering completes, when the cache misses, then the contested response is discarded and the gateway reads the new list', async () => {
  await seedPublic(env.DB, 'concurrent', 50, 'Concurrent withdrawal')
  let changed = false
  const assets = {
    async fetch(request: Request) {
      const response = await env.ASSETS.fetch(request)
      if (changed || new URL(request.url).pathname !== '/') return response
      const text = response.text.bind(response)
      response.text = async () => {
        const shell = await text()
        if (!changed) {
          changed = true
          await env.DB.prepare(
            "UPDATE decks SET hidden_at=50 WHERE id='concurrent'",
          ).run()
        }
        return shell
      }
      return response
    },
  } as Fetcher
  const cache = transport({ ...env, ASSETS: assets })
  const fresh = await cache.get()
  expect(changed).toBe(true)
  expect(fresh.headers.has('X-Home-Cache')).toBe(false)
  expect(await fresh.text()).not.toContain('/@owner/concurrent')
  expect((await cache.get()).headers.get('X-Home-Cache')).toBe('MISS')
  expect((await cache.get()).headers.get('X-Home-Cache')).toBe('HIT')
})

test('Given a shell that sets a cookie, when the anonymous home is requested, then only the private response carries the cookie and the entry is never stored', async () => {
  const assets = {
    async fetch(request: Request) {
      const response = await env.ASSETS.fetch(request)
      const headers = new Headers(response.headers)
      headers.set('Set-Cookie', 'example=local; Path=/')
      headers.set('Cf-Cache-Status', 'HIT')
      return new Response(response.body, { headers })
    },
  } as Fetcher
  const cache = transport({ ...env, ASSETS: assets })
  for (let i = 0; i < 2; i++) {
    const response = await cache.get()
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toContain('private, no-cache')
    expect(response.headers.has('Set-Cookie')).toBe(true)
    expect(response.headers.has('Cf-Cache-Status')).toBe(false)
    expect(response.headers.has('X-Home-Cache')).toBe(false)
  }
  // Twice for the page, which is not kept, and once for its slides, which are.
  expect(cache.misses).toBe(3)
})
