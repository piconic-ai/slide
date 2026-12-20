import { and, eq, isNull } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { decodeHTML } from 'entities'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { getPlatformProxy } from '../../test-platform'
import { withoutBfMarks } from '../../site/test-bf-marks'
import server from '../../app/routes'
import * as discovery from '../../communities/external-oembed-client'
import {
  articles,
  authorshipDisputes,
  decks,
  externalSlides,
  relatedLinks,
  suspensions,
} from '../../db/schema'
import { applyMigrations } from '../../db/test-migrations'
import { parseRegistration } from '../../external-slides/registration'
import { registerExternalSlide } from '../../external-slides/registration-store'
import {
  INVITED_ID,
  OWNER_ID,
  signIn,
  testEnv,
  TEST_ORIGIN,
  withInvited,
} from '../../publication/test-support'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = withInvited(testEnv(platform.env))
const db = drizzle(env.DB)
let author = ''
let claimant = ''
let other = ''
let seeded = 0

const send = (
  path: string,
  cookie = '',
  method = 'GET',
  options: { origin?: string; environment?: Env; lang?: string } = {},
) =>
  server.fetch(
    new Request(TEST_ORIGIN + path, {
      method,
      headers: {
        Cookie: cookie,
        ...(method === 'POST' ? { Origin: options.origin ?? TEST_ORIGIN } : {}),
        ...(options.lang ? { 'Accept-Language': options.lang } : {}),
        'CF-Connecting-IP': '192.0.2.2',
      },
      body: method === 'POST' ? new URLSearchParams() : undefined,
    }),
    options.environment ?? env,
  )
const text = async (response: Response) => decodeHTML(await response.text())

/** The author's registration of a fresh private document, with an article. */
async function seedRegistration() {
  const url = `https://private.example/talk-${++seeded}`
  const registration = parseRegistration(url)
  if (!registration.ok) throw Error('Invalid fixture URL')
  const registered = await registerExternalSlide(env.DB, registration.value, {
    owner: OWNER_ID,
    now: 10,
    startsPerDay: 50,
    cap: null,
  })
  if (registered.kind !== 'created') throw Error('Could not seed')
  await db
    .update(externalSlides)
    .set({ title: 'Private presentation' })
    .where(eq(externalSlides.deck_id, registered.id))
  await db.insert(articles).values({
    deck_id: registered.id,
    body: 'Original article',
    created_at: 1,
    updated_at: 1,
  })
  return {
    id: registered.id,
    url,
    page: '/reports/authorship/' + registered.id,
  }
}

const disputesOf = (deckId: string) =>
  db
    .select()
    .from(authorshipDisputes)
    .where(eq(authorshipDisputes.deck_id, deckId))

const codeOf = async (deckId: string, user = 'claimant') =>
  (
    await db
      .select()
      .from(authorshipDisputes)
      .where(
        and(
          eq(authorshipDisputes.deck_id, deckId),
          eq(authorshipDisputes.claimant_user_id, user),
        ),
      )
      .get()
  )?.verification_code ?? ''

/** Makes the next read of any source page give these descriptions. */
const pageSays = (...descriptions: string[]) =>
  vi.spyOn(discovery, 'discoverExternalPage').mockResolvedValue({
    image: null,
    title: 'Talk from the page',
    description: descriptions[0] ?? null,
    descriptions,
  })

beforeAll(async () => {
  await applyMigrations(env.DB)
  author = await signIn(env, 'alice')
  claimant = await signIn(env, 'bob', { id: 'claimant' })
  other = await signIn(env, 'carol', { id: 'other' })
})
beforeEach(async () => {
  vi.restoreAllMocks()
  // Registering reads the page's frame policy; nothing leaves the test.
  vi.spyOn(discovery, 'discoverFrameRefusal').mockResolvedValue(null)
  await db.delete(suspensions)
  // Each test starts with no recent read of a source page.
  await db.update(authorshipDisputes).set({ checked_at: null })
})
afterAll(() => platform.dispose())

test('F47-AC51: Given a registration, When anyone opens the dispute page, Then nothing is recorded and a signed-in claimant sees the steps and the issue button', async () => {
  const { id, page } = await seedRegistration()
  const signin = await send(page)
  expect(signin.status).toBe(401)
  expect(await signin.text()).toContain(encodeURIComponent(page))
  for (const lang of ['ja', 'en']) {
    const opened = await send(page, claimant, 'GET', { lang })
    expect(opened.status).toBe(200)
    expect(opened.headers.get('cache-control')).toContain('no-store')
    const body = await text(opened)
    for (const phrase of lang === 'ja'
      ? [
          '確認コードを発行する',
          '配布元の資料の説明文に、コードを書き足す',
          '「確かめる」を押す',
          '次の資料の作者がご自身なら',
          'slide.community がコードを確認できたら、この資料をご自身の下書きとして登録し直します。',
        ]
      : [
          'Issue verification code',
          'Add the code to the description',
          'If you are the author of the document below',
          'When slide.community finds the code, it registers the document again as your draft.',
        ])
      expect(body, lang).toContain(phrase)
    expect(body).toContain(`action="${page}/code"`)
    expect(body).toContain('https://private.example/talk-')
    expect(body).not.toContain('Private presentation')
  }
  expect(await disputesOf(id)).toEqual([])
})

test('F47-AC51, F47-AC57: Given the owner, an unknown registration, a foreign origin or a busy client, When a code is asked for, Then none is issued', async () => {
  const { id, page } = await seedRegistration()
  expect((await send(page, author)).status).toBe(404)
  expect((await send(page + '/code', author, 'POST')).status).toBe(404)
  expect(
    (await send('/reports/authorship/unknown-doc/code', claimant, 'POST'))
      .status,
  ).toBe(404)
  expect(
    (
      await send(page + '/code', claimant, 'POST', {
        origin: 'https://unrelated.example',
      })
    ).status,
  ).toBe(403)
  const limited = {
    ...env,
    MANAGEMENT_RATE_LIMITER: { limit: async () => ({ success: false }) },
  } as unknown as Env
  expect(
    (await send(page + '/code', claimant, 'POST', { environment: limited }))
      .status,
  ).toBe(429)
  expect(await disputesOf(id)).toEqual([])
})

test('F47-AC57: Given two claimants, When each issues a code and one issues again, Then each sees only their stable code, when it was issued and the check button, without the private source', async () => {
  const { id, page } = await seedRegistration()
  for (const cookie of [claimant, claimant, other]) {
    const issued = await send(page + '/code', cookie, 'POST')
    expect(issued.status).toBe(303)
    expect(issued.headers.get('location')).toBe(page)
  }
  const rows = await disputesOf(id)
  expect(rows).toHaveLength(2)
  for (const [user, cookie] of [
    ['claimant', claimant],
    ['other', other],
  ]) {
    const mine = rows.find((row) => row.claimant_user_id === user)!
    const theirs = rows.find((row) => row.claimant_user_id !== user)!
    const body = await text(await send(page, cookie))
    expect(body).toContain(mine.verification_code)
    expect(body).not.toContain(theirs.verification_code)
    expect(body).not.toContain('発行した日時')
    expect(body).toContain('説明文')
    expect(body).toContain(`action="${page}/check"`)
    expect(body).toContain('確かめる')
    expect(body).toContain('https://private.example/talk-')
    expect(body).not.toContain('Private presentation')
    expect(body).not.toMatch(/(?:alice|bob|carol)@/iu)
  }
  expect(rows.every((row) => row.requested_at === null)).toBe(true)
})

test('F47-AC58, F47-AC54: Given the code in the source description, When the claimant checks, Then the earlier registration, its article and links are deleted and the claimant lands on their new draft', async () => {
  const { id, url, page } = await seedRegistration()
  await send(page + '/code', claimant, 'POST')
  await send(page + '/code', other, 'POST')
  const read = pageSays('', `About the talk. ${await codeOf(id)}`)
  const checked = await send(page + '/check', claimant, 'POST')
  expect(checked.status).toBe(303)
  const location = checked.headers.get('location') ?? ''
  expect(location).toMatch(
    /^\/my\/slides\/external-[\w-]+\?authorship=verified$/u,
  )
  expect(read).toHaveBeenCalledTimes(1)
  expect(read.mock.calls[0]?.[0]).toBe(url)
  const original = await db.select().from(decks).where(eq(decks.id, id)).get()
  expect(original?.deleted_at).not.toBeNull()
  expect(await db.$count(articles, eq(articles.deck_id, id))).toBe(0)
  expect(await db.$count(relatedLinks, eq(relatedLinks.deck_id, id))).toBe(0)
  const statuses = Object.fromEntries(
    (await disputesOf(id)).map((row) => [row.claimant_user_id, row.status]),
  )
  expect(statuses).toEqual({ claimant: 'accepted', other: 'rejected' })
  const mine = await db
    .select({
      title: externalSlides.title,
      published: externalSlides.published_at,
    })
    .from(externalSlides)
    .innerJoin(decks, eq(decks.id, externalSlides.deck_id))
    .where(
      and(
        eq(decks.owner_user_id, 'claimant'),
        eq(externalSlides.source_url, url),
        isNull(decks.deleted_at),
      ),
    )
    .get()
  // The title comes from the page just read (F47-AC39), as a draft.
  expect(mine).toEqual({ title: 'Talk from the page', published: null })
  const edit = await text(await send(location, claimant))
  expect(edit).toContain('説明文に書き足した確認コードは、消してかまいません。')
  expect((await send(page, claimant)).status).toBe(404)
})

test.each([
  ['no description', []],
  ['another claimant’s code', ['slide-6ba7b810-9dad-11d1-80b4-00c04fd430c8']],
  ['the code cut short', ['CODE_PREFIX']],
])(
  'F47-AC58, F47-AC55: Given %s in the source descriptions, When the claimant checks, Then the registration stays and the page says the code was not found, why, and offers a retry and the operator',
  async (_, descriptions) => {
    const { id, page } = await seedRegistration()
    await send(page + '/code', claimant, 'POST')
    const code = await codeOf(id)
    pageSays(
      ...descriptions.map((value) =>
        value === 'CODE_PREFIX' ? code.slice(0, -2) : value,
      ),
    )
    const checked = await send(page + '/check', claimant, 'POST')
    expect(checked.headers.get('location')).toBe(page + '?result=missing')
    expect(
      (await db.select().from(decks).where(eq(decks.id, id)).get())?.deleted_at,
    ).toBeNull()
    const body = await text(await send(page + '?result=missing', claimant))
    for (const phrase of [
      '確認コードが見つかりませんでした',
      'よくある理由',
      '説明文ではない場所',
      '配布元に反映される前',
      'もう一度確かめる',
      '運営に確認を頼む',
      `action="${page}/request"`,
    ])
      expect(body).toContain(phrase)
    expect((await disputesOf(id))[0]?.status).toBe('pending')
  },
)

test('F47-AC58: Given an unreadable source page, When the claimant checks, Then it counts as not found', async () => {
  const { id, page } = await seedRegistration()
  await send(page + '/code', claimant, 'POST')
  vi.spyOn(discovery, 'discoverExternalPage').mockResolvedValue(null)
  expect(
    (await send(page + '/check', claimant, 'POST')).headers.get('location'),
  ).toBe(page + '?result=missing')
  expect(
    (await db.select().from(decks).where(eq(decks.id, id)).get())?.deleted_at,
  ).toBeNull()
})

test('F47-AC56: Given a check within the last minute, When the claimant checks again on any dispute, Then the page is not read and says when they can check', async () => {
  const first = await seedRegistration()
  const second = await seedRegistration()
  await send(first.page + '/code', claimant, 'POST')
  await send(second.page + '/code', claimant, 'POST')
  const read = pageSays('Nothing here')
  await send(first.page + '/check', claimant, 'POST')
  for (const target of [first, second]) {
    const again = await send(target.page + '/check', claimant, 'POST')
    expect(again.headers.get('location')).toBe(target.page + '?result=wait')
  }
  expect(read).toHaveBeenCalledTimes(1)
  const body = await text(await send(second.page + '?result=wait', claimant))
  expect(body).toMatch(/1 分に 1 回までです。あと (?:[1-5]?\d|60) 秒で/u)
  const english = await text(
    await send(second.page + '?result=wait', claimant, 'GET', { lang: 'en' }),
  )
  expect(english).toMatch(/Check again in \d+ seconds/u)
  // Another person is not held back by the claimant's check.
  await send(first.page + '/code', other, 'POST')
  expect(
    (await send(first.page + '/check', other, 'POST')).headers.get('location'),
  ).toBe(first.page + '?result=missing')
  // A minute later the claimant may read again.
  await db
    .update(authorshipDisputes)
    .set({ checked_at: Math.floor(Date.now() / 1000) - 61 })
    .where(eq(authorshipDisputes.claimant_user_id, 'claimant'))
  expect(
    (await send(second.page + '/check', claimant, 'POST')).headers.get(
      'location',
    ),
  ).toBe(second.page + '?result=missing')
  expect(read).toHaveBeenCalledTimes(3)
})

test('F47-AC55: Given a missing code, When the claimant asks the operator, Then the dispute is marked requested once and the page says what the operator does next', async () => {
  const { id, page } = await seedRegistration()
  expect((await send(page + '/request', claimant, 'POST')).status).toBe(303)
  expect(await disputesOf(id)).toEqual([])
  await send(page + '/code', claimant, 'POST')
  // Before any check, there is nothing to ask the operator about.
  await send(page + '/request', claimant, 'POST')
  expect((await disputesOf(id))[0]?.requested_at).toBeNull()
  pageSays('Nothing here')
  await send(page + '/check', claimant, 'POST')
  const asked = await send(page + '/request', claimant, 'POST')
  expect(asked.headers.get('location')).toBe(page)
  const [row] = await disputesOf(id)
  expect(row?.requested_at).not.toBeNull()
  await send(page + '/request', claimant, 'POST')
  expect((await disputesOf(id))[0]?.requested_at).toBe(row?.requested_at)
  for (const [lang, phrases] of [
    [
      'ja',
      [
        '運営に確認を頼みました。',
        '配布元のページで確認コードを確かめます',
        'コードを説明文に残しておいてください',
        'いまの登録が削除され',
      ],
    ],
    [
      'en',
      [
        'You asked the operator to check.',
        'checks that the code appears on the original page',
        'Keep the code in the description',
        'the current registration is deleted',
      ],
    ],
  ] as const) {
    const body = await text(
      await send(page + '?result=missing', claimant, 'GET', { lang }),
    )
    for (const phrase of phrases) expect(body, lang).toContain(phrase)
    expect(body).not.toContain(`action="${page}/request"`)
    expect(body).toContain('https://private.example/talk-')
  }
})

test('F47-AC50, F47-AC59: Given a claimant who issued a code, When they register the same URL again in the browser, Then nothing is checked and the warning says the code is issued with a button back to the dispute', async () => {
  const { id, url, page } = await seedRegistration()
  const register = async () =>
    (
      await server.fetch(
        new Request(`${TEST_ORIGIN}/my/slides/register-external`, {
          method: 'POST',
          headers: { Cookie: claimant, Origin: TEST_ORIGIN },
          body: new URLSearchParams({ url }),
        }),
        env,
      )
    ).headers.get('location')
  const notice = `/my/slides?registration=claimed&claim=${encodeURIComponent(id)}`
  // Without a code, registering shows the warning with the dispute button (F47-AC50).
  expect(await register()).toBe(notice)
  const fresh = await text(await send(notice, claimant))
  expect(withoutBfMarks(fresh)).toMatch(
    /<div class="notice-warning notice-stack" role="alert"><p>この資料は、ほかの作者がすでに登録しています。<\/p><a class="button-secondary" href="\/reports\/authorship\/[\w-]+">作者として異議を申し立てる<\/a><\/div>/u,
  )
  await send(page + '/code', claimant, 'POST')
  pageSays(await codeOf(id))
  // With a code, registering again neither reads the source nor switches.
  expect(await register()).toBe(notice)
  expect((await disputesOf(id))[0]?.checked_at).toBeNull()
  expect(
    (await db.select().from(decks).where(eq(decks.id, id)).get())?.deleted_at,
  ).toBeNull()
  for (const [lang, issued, resume] of [
    ['ja', '確認コードは発行済みです。', '異議申し立ての続きへ'],
    ['en', 'You already issued a verification code', 'Continue your dispute'],
  ] as const) {
    const list = await text(await send(notice, claimant, 'GET', { lang }))
    expect(list, lang).toContain(issued)
    expect(list, lang).toContain(
      `<a class="button-secondary" href="${page}">${resume}</a>`,
    )
  }
  // Another person who issued nothing still sees the plain warning.
  const other = await text(await send(notice, author))
  expect(other).not.toContain('確認コードは発行済み')
})

test('F47-AC51: Given a published external slide, When a reader opens more actions, Then its authorship link leads to the dispute page', async () => {
  const { id, page } = await seedRegistration()
  await db
    .update(externalSlides)
    .set({ published_at: 1, frame_refusal: 'x-frame-options' })
    .where(eq(externalSlides.deck_id, id))
  const path = '/@alice/private.example/talk-' + seeded
  const view = await send(path)
  expect(view.status).toBe(200)
  expect(await view.text()).toMatch(
    new RegExp(`<details[^>]*>[\\s\\S]*?href="${page}"`, 'u'),
  )
  expect(await (await send(path, author)).text()).not.toContain(
    'href="' + page + '"',
  )
})

test('F47-AC57: Given a suspended claimant or a deleted registration, When a code or a check is asked for, Then it is refused', async () => {
  const { id, page } = await seedRegistration()
  await send(page + '/code', other, 'POST')
  await db.insert(suspensions).values({
    user_id: 'claimant',
    reason: 'operator hold',
    suspended_at: 12,
    suspended_by: 'operator',
  })
  expect((await send(page + '/code', claimant, 'POST')).status).toBe(403)
  expect((await send(page + '/check', claimant, 'POST')).status).toBe(403)
  await db.update(decks).set({ deleted_at: 13 }).where(eq(decks.id, id))
  const read = pageSays('anything')
  expect((await send(page + '/code', other, 'POST')).status).toBe(404)
  expect(
    (await send(page + '/check', other, 'POST')).headers.get('location'),
  ).toBe(page)
  expect(read).not.toHaveBeenCalled()
  expect((await disputesOf(id)).map((row) => row.claimant_user_id)).toEqual([
    'other',
  ])
})

test('F47-AC54: Given the code found but the claimant at their daily start limit, When they check, Then nothing is deleted, the dispute stays open and the page says why', async () => {
  const { id, page } = await seedRegistration()
  await send(page + '/code', claimant, 'POST')
  // The claimant's own start today fills a limit of one.
  const own = parseRegistration(`https://own.example/start-${seeded}`)
  if (!own.ok) throw Error('Invalid fixture URL')
  await registerExternalSlide(env.DB, own.value, {
    owner: 'claimant',
    now: Math.floor(Date.now() / 1000),
    startsPerDay: 50,
    cap: null,
  })
  const limited = {
    ...env,
    UPLOAD_LIMITS: { startsPerDay: 1 },
  } as unknown as Env
  pageSays(await codeOf(id))
  const checked = await send(page + '/check', claimant, 'POST', {
    environment: limited,
  })
  expect(checked.headers.get('location')).toBe(
    page + '?result=daily_starts_exceeded',
  )
  expect(
    (await db.select().from(decks).where(eq(decks.id, id)).get())?.deleted_at,
  ).toBeNull()
  expect(await db.$count(articles, eq(articles.deck_id, id))).toBe(1)
  expect((await disputesOf(id))[0]?.status).toBe('pending')
  const body = await text(
    await send(page + '?result=daily_starts_exceeded', claimant),
  )
  expect(body).toContain('確認コードは見つかりましたが')
  expect(body).toContain('いまの登録は残っています')
  expect(body).toContain(
    '直近24時間にスライドを置き始められる回数に達しました。',
  )
  // Within the limit again, the same code switches the registration.
  await db.update(authorshipDisputes).set({ checked_at: null })
  expect(
    (await send(page + '/check', claimant, 'POST')).headers.get('location'),
  ).toMatch(/^\/my\/slides\/external-[\w-]+\?authorship=verified$/u)
})

test('F47-AC54: Given the earlier registrant deletes it and a third person registers the URL while the claimant is checked, When the code is found, Then the third registration survives and nothing else changes', async () => {
  const { id, url, page } = await seedRegistration()
  await send(page + '/code', claimant, 'POST')
  const code = await codeOf(id)
  let third = ''
  vi.spyOn(discovery, 'discoverExternalPage').mockImplementation(async () => {
    // While the page is read: the author deletes, and someone else registers.
    await db.update(decks).set({ deleted_at: 20 }).where(eq(decks.id, id))
    const registration = parseRegistration(url)
    if (!registration.ok) throw Error('Invalid fixture URL')
    const registered = await registerExternalSlide(env.DB, registration.value, {
      owner: INVITED_ID,
      now: 21,
      startsPerDay: 50,
      cap: null,
    })
    if (registered.kind !== 'created') throw Error('Could not register')
    third = registered.id
    return {
      image: null,
      title: 'Talk from the page',
      description: null,
      descriptions: [code],
    }
  })
  const checked = await send(page + '/check', claimant, 'POST')
  expect(checked.headers.get('location')).toBe(page)
  expect(
    (await db.select().from(decks).where(eq(decks.id, third)).get())
      ?.deleted_at,
  ).toBeNull()
  const mine = await db
    .select({ id: decks.id })
    .from(externalSlides)
    .innerJoin(decks, eq(decks.id, externalSlides.deck_id))
    .where(
      and(
        eq(decks.owner_user_id, 'claimant'),
        eq(externalSlides.source_url, url),
      ),
    )
  expect(mine).toEqual([])
  expect((await disputesOf(id))[0]?.status).not.toBe('accepted')
})
