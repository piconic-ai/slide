import { afterAll, beforeEach, expect, test, vi } from 'vitest'
import server from '../../src/app/routes'
import { accessTeam, AUDIENCE, TEAM } from '../../src/operator/test-support'
import { pictureKey, smallPictureKey } from '../../src/profile/picture-store'
import { getPlatformProxy } from '../../src/test-platform'
import type { ResolvedWorker } from '../../src/worker-config'
import settings from '../cloudflare.config'
import { buildSample } from '../sample/build'
import { AUTHOR } from '../sample/people'
import type { Sample } from '../sample/sample'
import { SLIDES } from '../sample/slides'
import { SLOW_COVERS } from './late-covers'
import { AS_AUTHOR, AS_READER, previewSite } from './site-routes'

const ORIGIN = 'https://preview.slide.community'
const platform = await getPlatformProxy<Env>({
  persist: false,
  worker: settings.worker as unknown as ResolvedWorker,
  assetsDirectory: 'public',
})
const env = {
  ...platform.env,
  ACCESS_TEAM_DOMAIN: TEAM,
  ACCESS_AUD: AUDIENCE,
} as unknown as Env
const { DB, UPLOADS } = env
const sample = buildSample(ORIGIN, Date.now())

const FACE = pictureKey('910002')
/** The sample of a build a moment later, in which a person has another face. */
const LATER: Sample = {
  ...sample,
  madeAt: sample.madeAt + 1,
  files: sample.files.map((file) =>
    file.key === FACE
      ? { key: FACE, type: 'image/png', text: 'another face' }
      : file,
  ),
}

const { keys, sign } = await accessTeam()
const pass = await sign()
afterAll(() => platform.dispose())

const tables = async () =>
  (
    await DB.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND substr(name, 1, 4) <> '_cf_' AND name NOT LIKE 'sqlite_%'",
    ).all<{ name: string }>()
  ).results.map(({ name }) => name)

beforeEach(async () => {
  const left = await tables()
  await DB.batch([
    DB.prepare('PRAGMA defer_foreign_keys = on'),
    ...left.reverse().map((name) => DB.prepare(`DROP TABLE "${name}"`)),
  ])
})

/** A phone that Cloudflare Access let through: it opens pages and keeps its cookies. */
function visitor(of: Sample = sample, bound: Env = env) {
  const site = previewSite(server, of, () => keys)
  const jar = new Map<string, string>()
  const ask = async (
    path: string,
    headers: Record<string, string>,
    init: RequestInit = {},
  ) => {
    const response = await site.fetch(
      new Request(new URL(path, ORIGIN), {
        ...init,
        redirect: 'manual',
        headers: {
          'Cf-Access-Jwt-Assertion': pass,
          Accept: 'text/html',
          Cookie: [...jar]
            .map(([name, value]) => `${name}=${value}`)
            .join('; '),
          ...headers,
        },
      }),
      bound,
    )
    for (const cookie of response.headers.getSetCookie()) {
      const [, name = '', value = ''] = /^([^=]+)=([^;]*)/.exec(cookie) ?? []
      if (/max-age=0\b/i.test(cookie)) jar.delete(name)
      else jar.set(name, value)
    }
    return response
  }
  return {
    open: (path: string, headers: Record<string, string> = {}) =>
      ask(path, headers),
    /** Sends a form of a page. */
    send: (path: string, fields: Record<string, string> = {}) =>
      ask(
        path,
        { Origin: ORIGIN },
        { method: 'POST', body: new URLSearchParams(fields) },
      ),
    jar,
  }
}

test.each([
  ['no pass', { 'Cf-Access-Jwt-Assertion': '' }, {}],
  ['a pass that nobody signed', { 'Cf-Access-Jwt-Assertion': 'a.b.c' }, {}],
  [
    'a pass for another application',
    { 'Cf-Access-Jwt-Assertion': await sign({ aud: 'b'.repeat(64) }) },
    {},
  ],
  ['no application of Access in the settings', {}, { ACCESS_AUD: '' }],
])(
  'PRV-AC3: Given %s, When a page is opened, Then there is nothing, and nothing is made',
  async (_, headers, setting) => {
    const { open } = visitor(sample, { ...env, ...setting } as Env)
    for (const path of ['/', '/my/slides', AS_AUTHOR]) {
      const response = await open(path, headers)
      expect(response.status).toBe(404)
      expect(await response.text()).toBe('Not found')
      expect(response.headers.getSetCookie()).toEqual([])
    }
    expect(await tables()).toEqual([])
  },
)

test('PRV-AC3: Given a person whom Access let through, When pages and slides are opened, Then none of them may be listed by a search engine', async () => {
  const { open } = visitor()
  expect((await open('/')).headers.get('X-Robots-Tag')).toBe(
    'noindex, nofollow',
  )
  const page = await (await open('/@yuzu/first-talk')).text()
  const slides =
    /https:\/\/d-[0-9a-f-]{36}-preview\.slideusercontent\.com\//.exec(page)?.[0]
  expect(slides).toBeDefined()
  // Their own host asks for no pass: a frame could not show one.
  const content = await open(slides!, {
    'Cf-Access-Jwt-Assertion': '',
    Cookie: '',
    'Sec-Fetch-Dest': 'iframe',
    'Sec-Fetch-Site': 'cross-site',
  })
  expect(content.status).toBe(200)
  expect(content.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
  // By this the deploy knows that the new build answers (preview-site/checks.mjs).
  expect(content.headers.get('X-Preview-Site')).toBe(
    new Date(sample.madeAt).toISOString(),
  )
  expect(await content.text()).toContain('1 枚目を、声に出して読む')
})

test('PRV-AC4: Given a first visit, When a page of an author is opened, Then it is the page of the author of the sample, and stays so', async () => {
  const { open } = visitor()
  for (let turn = 0; turn < 2; turn += 1) {
    const response = await open('/my/slides')
    expect(response.status).toBe(200)
    // Their draft, which nobody else sees.
    expect(await response.text()).toContain('つぎに話したいこと')
  }
  const { results } = await DB.prepare('SELECT user_id FROM auth_session').all()
  expect(results).toEqual([{ user_id: AUTHOR.id }])
})

test('PRV-AC4: Given the address for readers, When it is opened, Then pages are those of a reader who is not signed in, until the address for the author is', async () => {
  const { open } = visitor()
  await open('/')
  expect((await open(AS_READER)).headers.get('Location')).toBe('/')
  expect((await open('/')).status).toBe(200)
  expect((await open('/my/slides')).status).not.toBe(200)
  expect((await open(AS_AUTHOR)).headers.get('Location')).toBe('/')
  expect((await open('/my/slides')).status).toBe(200)
})

test.each<[string, (visit: ReturnType<typeof visitor>) => Promise<Response>]>([
  ['the address for readers was opened', ({ open }) => open(AS_READER)],
  ['the author signed out', ({ send }) => send('/auth/logout')],
])(
  'PRV-AC10: Given %s, When a code is asked for on the login page, Then the author of the sample is signed in, on the page that a sign-in leads to',
  async (_, leave) => {
    const visit = visitor()
    await visit.open('/')
    await leave(visit)
    expect((await visit.open('/my/slides')).status).not.toBe(200)

    const to = '/@yuzu/first-talk'
    const login = await visit.open(`/login?to=${to}`)
    expect(await login.text()).toContain('コードを送る')
    const answer = await visit.send('/login', {
      email: 'mio@slide.example',
      to,
    })
    expect(answer.status).toBe(303)
    expect(answer.headers.get('Location')).toBe(to)
    expect((await visit.open(to)).status).toBe(200)
    const session = await visit.open('/api/session', { Accept: '*/*' })
    expect(await session.json()).toMatchObject({
      signedIn: true,
      handle: 'yuzu',
    })
  },
)

test.each([
  ['/', 'はじめての登壇で、話したこと'],
  ['/@yuzu', 'ゆず'],
  ['/@yuzu/first-talk', 'うちも同じ'],
  ['/@shimokita-lt', 'しもきた LT ナイト'],
  ['/link/shimokita-lt.example/night/12', 'カレーの水分を'],
  ['/@yonayona-make', '猫の首輪に、加速度センサー'],
  // What the author put notes on.
  ['/my/activity', '踏切の待ち時間を、測りつづけた話'],
  ['/notifications', 'りん'],
  ['/avatars/910002', null],
])(
  'PRV-AC4: Given the sample, When %s is opened, Then it is shown with what the sample holds',
  async (path, words) => {
    const { open } = visitor()
    let response = await open(path)
    const moved = response.headers.get('Location')
    if (moved) response = await open(moved)
    expect(response.status).toBe(200)
    if (words) expect(await response.text()).toContain(words)
  },
)

test('PRV-AC6: Given a place where people have worked, When a later version answers, Then it is as the sample is, and a version before leaves it so', async () => {
  const first = visitor()
  await first.open('/my/slides')
  await Promise.all(
    ['left/behind', smallPictureKey('910002')].map((key) =>
      UPLOADS.put(key, 'x'),
    ),
  )
  await DB.batch([
    DB.prepare('DELETE FROM sticky_notes'),
    DB.prepare('CREATE TABLE of_another_branch (id TEXT)'),
  ])
  const secret = await DB.prepare(
    "SELECT value FROM preview_site WHERE name = 'secret'",
  ).first('value')

  // Built before those files were left, as the version before answers until the deploy.
  const later = visitor(LATER)
  // A page that was open goes on with the cookies of the version before, whose session is
  // gone, and asks for the next page by itself.
  for (const [name, value] of first.jar) later.jar.set(name, value)
  // The pictures on it ask before any page does, and are no visit.
  const face = await later.open('/avatars/910002', { Accept: 'image/*' })
  expect(face.status).toBe(200)
  expect(
    await DB.prepare('SELECT count(*) AS n FROM auth_session').first('n'),
  ).toBe(0)
  const response = await later.open('/my/activity')
  expect(response.status).toBe(200)
  expect(await response.text()).toContain('踏切の待ち時間を、測りつづけた話')
  expect(await tables()).not.toContain('of_another_branch')
  expect((await UPLOADS.list()).objects).toHaveLength(sample.files.length)

  await DB.prepare('DELETE FROM sticky_notes').run()
  await visitor().open('/')
  const notes = await DB.prepare(
    'SELECT count(*) AS n FROM sticky_notes',
  ).first('n')
  expect(notes).toBe(0)
  expect(
    await DB.prepare(
      "SELECT value FROM preview_site WHERE name = 'secret'",
    ).first('value'),
  ).toBe(secret)
})

/** The settings with a bucket that does some things its own way. */
const withBucket = (own: Partial<R2Bucket>) =>
  ({
    ...env,
    UPLOADS: {
      get: UPLOADS.get.bind(UPLOADS),
      put: UPLOADS.put.bind(UPLOADS),
      list: UPLOADS.list.bind(UPLOADS),
      delete: UPLOADS.delete.bind(UPLOADS),
      ...own,
    },
  }) as unknown as Env

const madeAt = () =>
  DB.prepare("SELECT value FROM preview_site WHERE name = 'made_at'").first(
    'value',
  )

test('PRV-AC6: Given an empty place, When many ask at once, Then each is answered from the one sample, and each file is written once', async () => {
  const written: string[] = []
  const counted = withBucket({
    put: ((key: string, ...rest: [string]) => {
      written.push(key)
      return UPLOADS.put(key, ...rest)
    }) as R2Bucket['put'],
  })
  const responses = await Promise.all(
    Array.from({ length: 4 }, () => visitor(sample, counted).open('/@yuzu')),
  )
  expect(responses.map(({ status }) => status)).toEqual([200, 200, 200, 200])
  expect(await DB.prepare('SELECT count(*) AS n FROM decks').first('n')).toBe(
    SLIDES.length,
  )
  expect(written.toSorted()).toEqual(
    sample.files.map(({ key }) => key).toSorted(),
  )
})

/** A visit to the sample whose files do not get through until they are let go. */
async function slowVisit() {
  const [held, free] = [
    Promise.withResolvers<void>(),
    Promise.withResolvers<void>(),
  ]
  const bucket = withBucket({
    put: (async (...file: Parameters<R2Bucket['put']>) => {
      held.resolve()
      await free.promise
      return UPLOADS.put(...file)
    }) as R2Bucket['put'],
  })
  const answered = visitor(sample, bucket).open('/my/slides')
  await held.promise
  return { answered, letGo: free.resolve }
}

test('PRV-AC6: Given a version that is slow to fill the place, When a later one comes meanwhile, Then the later sample is the one that stays, with its pictures', async () => {
  const slow = await slowVisit()
  const next = visitor(LATER).open('/')
  slow.letGo()
  expect((await slow.answered).status).toBe(200)
  expect((await next).status).toBe(200)
  expect(await madeAt()).toBe(String(LATER.madeAt))
  expect(await (await UPLOADS.get(FACE))!.text()).toBe('another face')
})

test('PRV-AC6: Given a request that fills the place for over a minute, When another comes, Then it takes over, and the first leaves the tables alone', async () => {
  const slow = await slowVisit()
  await DB.prepare(
    "UPDATE preview_site SET value = CAST(value AS INTEGER) - 61000 WHERE name = 'claim'",
  ).run()
  expect((await visitor(LATER).open('/')).status).toBe(200)
  await DB.prepare('DELETE FROM sticky_notes').run()
  slow.letGo()
  expect((await slow.answered).status).toBe(200)
  expect(await madeAt()).toBe(String(LATER.madeAt))
  expect(
    await DB.prepare('SELECT count(*) AS n FROM sticky_notes').first('n'),
  ).toBe(0)
})

test('PRV-AC6: Given files of before that cannot be taken away, When the next request comes, Then it starts over, and none is left', async () => {
  await UPLOADS.put('left/behind', 'x')
  const told = vi.spyOn(console, 'error').mockImplementation(() => {})
  const broken = withBucket({
    list: () => Promise.reject(new Error('no list today')),
  })
  const refused = await visitor(sample, broken).open('/')
  expect(refused.status).toBe(500)
  // The deploy tells by this that it is the new build that fails (preview-site/checks.mjs).
  expect(refused.headers.get('X-Preview-Site')).toBe(
    new Date(sample.madeAt).toISOString(),
  )
  expect(told).toHaveBeenCalledWith(new Error('no list today'))
  told.mockRestore()

  expect((await visitor().open('/')).status).toBe(200)
  expect((await UPLOADS.list()).objects).toHaveLength(sample.files.length)
})

test('PRV-AC6: Given an empty place, When a host of the slides is asked for a version that is not there, Then it is missing and the sample is in place', async () => {
  const response = await visitor().open(
    'https://d-00000000-0000-4000-8000-000000000000-preview.slideusercontent.com/',
    { 'Cf-Access-Jwt-Assertion': '' },
  )
  expect(response.status).toBe(404)
  expect(await DB.prepare('SELECT count(*) AS n FROM decks').first('n')).toBe(
    SLIDES.length,
  )
})

test('PRV-AC9: Given the address that makes covers slow, When it is opened twice, Then a cover is late and then is not, and the page is the author’s all the while', async () => {
  const { open } = visitor()
  const cover = '/covers/small/480/none.webp'
  const taken = async () => {
    const before = performance.now()
    await open(cover, { Accept: 'image/*' })
    return performance.now() - before
  }
  await open('/')
  expect(await taken()).toBeLessThan(1000)
  expect((await open(SLOW_COVERS)).headers.get('Location')).toBe('/')
  expect(await taken()).toBeGreaterThanOrEqual(1000)
  expect((await open('/my/slides')).status).toBe(200)
  await open(SLOW_COVERS)
  expect(await taken()).toBeLessThan(1000)
})
