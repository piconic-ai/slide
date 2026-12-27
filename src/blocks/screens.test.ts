import { SETTINGS_PATHS } from '../site/settings-list'
import { DomUtils, parseDocument } from 'htmlparser2'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { withoutBfMarks } from '../site/test-bf-marks'
import { accounts, blocks, follows, mutes } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  INVITED_ID,
  OWNER_ID,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
  withInvited,
} from '../publication/test-support'

const platform = await getPlatformProxy<Env>({ persist: false })
const database = platform.env.DB
const db = drizzle(database)
const env = withInvited(testEnv(platform.env))
const bobSlide = '/@bob/talk'
const aliceSlide = '/@alice/keynote'
const carolId = '999'
let alice = ''
let bob = ''

beforeAll(async () => {
  await applyMigrations(database)
  alice = await signIn(env, 'alice')
  bob = await signIn(env, 'bob', { id: INVITED_ID })
  await db
    .insert(accounts)
    .values({ user_id: carolId, handle: 'carol', created_at: 1 })
  await seedPublic(database, 'talk', 2, 'Bob’s talk', INVITED_ID)
  await seedPublic(database, 'keynote', 1, 'Alice’s keynote', OWNER_ID)
})
beforeEach(async () => {
  await db.batch([db.delete(blocks), db.delete(follows), db.delete(mutes)])
})
afterAll(() => platform.dispose())

const get = (path: string, cookie = alice) =>
  server.fetch(
    new Request(new URL(path, TEST_ORIGIN), {
      headers: cookie ? { Cookie: cookie } : {},
    }),
    env,
  )

const page = async (path: string, cookie = alice) => {
  const response = await get(path, cookie)
  expect(response.status).toBe(200)
  return response.text()
}

const aliceBlocksBob = () =>
  db.insert(blocks).values({
    blocker_user_id: OWNER_ID,
    blocked_user_id: INVITED_ID,
    created_at: 10,
  })

const viewerMenu = (html: string) =>
  /<details class="action-menu more-menu" data-menu(?:="")?(?: bf-s="[^"]*")?>([\s\S]*?)<\/details>/.exec(
    html,
  )?.[1] ?? ''

function profileMenu(page: string) {
  const menu = DomUtils.findOne(
    (el) =>
      el.name === 'details' &&
      Object.hasOwn(el.attribs, 'data-menu') &&
      (el.attribs.class ?? '').split(' ').includes('profile-menu'),
    parseDocument(page).children,
  )
  return (
    menu &&
    DomUtils.getElementsByTagName('a', menu).map((link) => ({
      href: link.attribs.href,
      label: DomUtils.textContent(link).trim(),
    }))
  )
}

const hrefOf = (html: string) =>
  /href="(\/blocks\/new\?[^"]+)"/.exec(html)?.[1]?.replaceAll('&amp;', '&')

test.each([
  ['ja', 'この作者をブロック', 'この人をブロック'],
  ['en', 'Block this author', 'Block this person'],
])(
  'F32-AC14: Given Alice reads Bob’s slides and profile in %s, When she opens each ⋯ menu, Then it offers to block him through the confirmation page',
  async (lang, onSlides, onProfile) => {
    const slides = viewerMenu(await page(`${bobSlide}?lang=${lang}`))
    expect(slides).toMatch(new RegExp(`>\\s*${onSlides}\\s*</a\\s*>`))
    expect(hrefOf(slides)).toBe(
      `/blocks/new?${new URLSearchParams({ handle: 'bob', slide: bobSlide })}`,
    )
    expect(slides.indexOf('/blocks/new')).toBeGreaterThan(
      slides.indexOf('/mutes/new'),
    )

    const profile = profileMenu(await page(`/@bob?lang=${lang}`))
    expect(profile).toEqual([
      {
        label: onProfile,
        href:
          '/blocks/new?' +
          new URLSearchParams({ handle: 'bob', slide: '/@bob' }),
      },
    ])
  },
)

test.each([
  ['ja', 'ブロック中'],
  ['en', 'Blocked'],
])(
  'F32-AC20: Given Alice blocked Bob, When she opens his profile’s ⋯ menu in %s, Then it says she is blocking him and leads to her list of blocked people',
  async (lang, blocking) => {
    await aliceBlocksBob()

    const profile = profileMenu(await page(`/@bob?lang=${lang}`))

    expect(profile).toEqual([{ href: '/settings/blocks', label: blocking }])
  },
)

test('F32-AC20: Given Alice blocked Bob, When Bob opens Alice’s profile’s ⋯ menu, Then it still offers to block her and says nothing of her block', async () => {
  await aliceBlocksBob()

  const profile = profileMenu(await page('/@alice', bob))

  expect(profile).toEqual([
    {
      href:
        '/blocks/new?' +
        new URLSearchParams({ handle: 'alice', slide: '/@alice' }),
      label: 'この人をブロック',
    },
  ])
})

test('F32-AC11: Given Alice on her own slides and profile, When the pages are read, Then neither offers to block', async () => {
  expect(await page(aliceSlide)).not.toContain('/blocks/new')
  expect(await page('/@alice')).not.toContain('/blocks/new')
})

test('F32-AC12: Given a reader who is not signed in, When they read Bob’s slides and profile, Then neither offers to block', async () => {
  expect(await page(bobSlide, '')).not.toContain('/blocks/new')
  expect(await page('/@bob', '')).not.toContain('/blocks/new')
})

test.each([
  ['ja', 'この人はフォローできません。'],
  ['en', 'You can’t follow this person.'],
])(
  'F32-AC2: Given Alice blocked Bob, When Bob opens Alice’s profile in %s, Then the follow button is disabled with only the line saying he cannot follow',
  async (lang, refused) => {
    await aliceBlocksBob()

    const html = await page(`/@alice?lang=${lang}`, bob)

    const button = /<button\b[^>]*aria-describedby="follow-refused"[^>]*>/.exec(
      html,
    )?.[0]
    expect(button).toMatch(/\sdisabled(?:[\s=>])/)
    expect(html).toContain(
      `<p class="field-note" id="follow-refused">${refused}</p>`,
    )
    expect(html).not.toContain('action="/follows"')
  },
)

test('F32-AC2, F32-AC8: Given Alice blocked Bob, When Bob opens the follow page for her, Then it says only that he cannot follow', async () => {
  await aliceBlocksBob()

  const html = await page(
    `/follows/new?${new URLSearchParams({ handle: 'alice', slide: aliceSlide })}`,
    bob,
  )

  expect(html).toContain('<p>この人はフォローできません。</p>')
  expect(html).not.toContain('action="/follows"')
  expect(html).not.toMatch(/ブロックされ|blocked/i)
})

test.each([
  ['ja', 'この人はフォローできません。'],
  ['en', 'You can’t follow this person.'],
])(
  'F32-AC2: Given Alice blocked Bob, When Alice opens Bob’s profile in %s, Then the follow button is disabled with the same line as Bob sees',
  async (lang, refused) => {
    await aliceBlocksBob()

    const html = await page(`/@bob?lang=${lang}`, alice)

    const button = /<button\b[^>]*aria-describedby="follow-refused"[^>]*>/.exec(
      html,
    )?.[0]
    expect(button).toMatch(/\sdisabled(?:[\s=>])/)
    expect(html).toContain(
      `<p class="field-note" id="follow-refused">${refused}</p>`,
    )
    expect(html).not.toContain('action="/follows"')
  },
)

test('F32-AC2: Given Alice blocked Bob, When Alice opens the follow page for him, Then it says only that she cannot follow', async () => {
  await aliceBlocksBob()

  const html = await page(
    `/follows/new?${new URLSearchParams({ handle: 'bob', slide: bobSlide })}`,
    alice,
  )

  expect(html).toContain('<p>この人はフォローできません。</p>')
  expect(html).not.toContain('action="/follows"')
})

async function bobsResponses() {
  const paths = [
    bobSlide,
    aliceSlide,
    '/@bob',
    '/settings',
    ...Object.values(SETTINGS_PATHS),
    '/notifications',
    '/api/public/slides',
  ]
  return Promise.all(
    paths.map(async (path) => {
      const response = await get(path, bob)
      return {
        path,
        status: response.status,
        // Instance suffixes are random for each SSR. Compare the complete
        // component props and markup, including every preference value.
        body: (await response.text()).replace(
          /bf-s="(PreferenceSwitch|ViewerLists)_[a-z0-9]+"/gu,
          'bf-s="$1"',
        ),
      }
    }),
  )
}

test('F32-AC8: Given Bob can see both slides, his profile, settings, notifications and the new slides, When Alice blocks him, Then all of them stay the same, Alice’s profile only changes its follow button, and nothing says so, on the top page either', async () => {
  const before = await bobsResponses()
  const profileBefore = await page('/@alice', bob)

  await aliceBlocksBob()

  expect(await bobsResponses()).toEqual(before)
  const profileAfter = await page('/@alice', bob)
  expect(profileAfter).not.toBe(profileBefore)
  // The top page no longer names Alice among the new people (F44-AC17).
  const top = await page('/', bob)
  for (const text of [profileAfter, top, ...before.map((r) => r.body)])
    expect(text).not.toMatch(
      /ブロックされ|ブロック中|you(?:’|')?ve been blocked/i,
    )
  // What remains of the change is the follow button and its line alone.
  const head = (html: string) =>
    html
      .replace(/<div class="follow-refused">[\s\S]*?<\/div>/, '')
      .replace(/<form class="follow-form"[\s\S]*?<\/form>/, '')
  expect(head(profileAfter)).toBe(head(profileBefore))
}, 30_000)

test('F32-AC10, F32-AC13: Given Alice blocked Bob and muted Carol, When she opens the settings, Then blocked people come before muted people, each in its own list, with a button to unblock Bob', async () => {
  await aliceBlocksBob()
  await db.insert(mutes).values({
    muter_user_id: OWNER_ID,
    muted_user_id: carolId,
    created_at: 10,
  })

  const html = withoutBfMarks(await page('/settings/blocks'))

  const blocked =
    /<section class="panel" id="blocks">([\s\S]*?)<\/section>/.exec(
      html,
    )?.[1] ?? ''
  const muted =
    /<section class="panel" id="mutes">([\s\S]*?)<\/section>/.exec(html)?.[1] ??
    ''
  expect(html.indexOf('id="blocks"')).toBeLessThan(html.indexOf('id="mutes"'))
  expect(blocked).toContain('<h2>ブロックしている人</h2>')
  expect(blocked).toContain('action="/blocks/bob/release"')
  expect(blocked).toContain('aria-label="@bob のブロックを解除"')
  expect(blocked).toMatch(/>\s*ブロックを解除\s*<\/button>/)
  expect(blocked).not.toContain('carol')
  expect(muted).toContain('action="/mutes/carol/release"')
  expect(muted).not.toContain('bob')
})

test('F32-AC13: Given Alice blocked nobody, When she opens the settings, Then the blocked list says so', async () => {
  expect(await page('/settings/blocks')).toContain(
    'ブロックしている人はいません。',
  )
})
