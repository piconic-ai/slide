import { drizzle } from 'drizzle-orm/d1'
import { eq } from 'drizzle-orm'
import { DomUtils, parseDocument } from 'htmlparser2'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import server from '../../app/routes'
import { dayViewSchema } from '../../activity/day-view'
import { landingOf } from '../../auth/landing'
import { addExternalTalk } from '../../communities/external-talk-store'
import {
  resetCommunities,
  seedCommunity,
} from '../../communities/test-communities'
import { decks } from '../../db/schema'
import { applyMigrations } from '../../db/test-migrations'
import {
  INVITED_ID,
  OWNER_ID,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../../publication/test-support'
import {
  createExternalNote,
  createStickyNote,
  updateStickyNote,
} from '../../sticky-notes/store'
import { dayKey } from '../../share/dates'
import { getPlatformProxy } from '../../test-platform'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)
const db = env.DB
const DAY = 24 * 60 * 60
/** This year: the page says no other one with a date. */
const YEAR = Number(dayKey(Date.now()).slice(0, 4))
/** Noon in Japan of a day in December. */
const noon = (day: number) => Date.UTC(YEAR, 11, day, 3) / 1000
let cookie: string
let version: string

beforeAll(() => applyMigrations(db))
beforeEach(async () => {
  await resetCommunities(db)
  cookie = await signIn(env, 'reader')
  await signIn(env, 'speaker', { id: INVITED_ID })
  version = await seedPublic(db, 'talk', noon(1), 'The talk', INVITED_ID)
})
afterAll(() => platform.dispose())

const request = (
  path: string,
  headers: Record<string, string> = { Cookie: cookie },
) => server.fetch(new Request(TEST_ORIGIN + path, { headers }), env)
async function page(query = '') {
  const res = await request('/my/activity' + query)
  expect(res.status).toBe(200)
  expect(res.headers.get('Cache-Control')).toMatch(/^private, no-store/)
  return res.text()
}
const note = (
  id: string,
  now: number,
  { deckId = 'talk', userId = OWNER_ID, page = 3 as number | null } = {},
) =>
  createStickyNote(db, {
    id,
    userId,
    deck: { deckId, slug: deckId, title: 'Old', authorHandle: 'old-author' },
    input: { note: `${id} <b>&amp;`, page, color: 'yellow' },
    now,
  })

/** The days of a page: the date, where each cover leads, and what stands under it. */
function days(html: string) {
  const say = (node: Parameters<typeof DomUtils.textContent>[0]) =>
    DomUtils.textContent(node).replace(/\s+/g, ' ').trim()
  const having =
    (name: string) => (node: { attribs: Record<string, string> }) =>
      (node.attribs.class ?? '').split(' ').includes(name)
  return DomUtils.findAll(having('day'), parseDocument(html).children).map(
    (day) => [
      say(DomUtils.findOne(({ name }) => name === 'time', day.children)!),
      ...DomUtils.findAll(having('day-slide'), day.children).map((slide) => ({
        href: DomUtils.findOne(having('slide'), slide.children)!.attribs.href,
        under: say(DomUtils.findOne(having('day-under'), slide.children)!),
      })),
    ],
  )
}

test('F54-AC1: Given nobody signed in, When the activity is opened, Then it asks to sign in and to come back here, and its days are refused', async () => {
  const res = await request('/my/activity', {})
  expect(res.status).toBe(401)
  expect(await res.text()).toContain('href="/login?to=%2Fmy%2Factivity"')
  const more = await request('/api/activity/days?after=2026-12-27', {})
  expect(more.status).toBe(401)
})

test('F54-AC2, F54-AC5, F54-AC21: Given two readers with notes, When one opens the activity, Then only theirs are there, counted, and read once notes are asked for', async () => {
  await note('night', noon(20) + 60, { page: 5 })
  await note('morning', noon(20), { page: 7 })
  await note('of another', noon(20), { userId: INVITED_ID })
  // Where the notes are in sight, in any tab of the browser.
  const href = '/@speaker/talk/5#notes'
  const all = await page()
  expect(days(all)).toEqual([['12月20日', { href, under: '付箋 2 枚' }]])
  expect(all).not.toContain('morning &lt;b')
  expect(all).not.toContain('of another')
  expect(days(await page('?kind=notes'))).toEqual([
    ['12月20日', { href, under: 'morning <b>&amp;night <b>&amp;' }],
  ])
  await updateStickyNote(db, {
    userId: OWNER_ID,
    id: 'morning',
    patch: { marked: true },
    now: noon(21),
  })
  const pressed = (html: string) =>
    [
      ...html.split('<main')[1]!.matchAll(/<button[^>]* aria-pressed="(\w+)"/g),
    ].map(([, is]) => is)
  expect(pressed(await page('?kind=notes'))).toEqual(['true', 'false'])
})

test('F54-AC11, F54-AC12: Given notes, When words are searched for, Then the field holds them, the kinds keep them, and what does not have them is not there', async () => {
  await note('first', noon(20))
  await note('second', noon(19), { page: 4 })
  const found = await page('?kind=notes&q=%20FIRST%20')
  expect(days(found)).toHaveLength(1)
  expect(found).toMatch(/<input[^>]* value="FIRST"/)
  expect(found).toMatch(/<input[^>]* name="kind" value="notes"/)
  expect(found).toContain('href="/my/activity?kind=slides&amp;q=FIRST"')
  const none = await page('?q=%3Cnowhere%3E')
  expect(days(none)).toEqual([])
  expect(none).toContain('「&lt;nowhere&gt;」を含むものはありません。')
})

test('F54-AC13, F54-AC12: Given eleven days of notes, When the page is opened, Then ten are there, the rest come after them, and an address with more days brings all', async () => {
  for (let n = 0; n < 11; n++)
    await note(`note-${n}`, noon(10) + n * DAY, { page: n + 1 })
  const first = days(await page('?kind=notes'))
  expect(first).toHaveLength(10)
  expect(first[0]?.[0]).toBe('12月20日')
  expect(days(await page('?kind=notes&days=20'))).toHaveLength(11)
  const more = async (query: string) => {
    const res = await request('/api/activity/days?' + query)
    if (res.ok)
      expect(res.headers.get('Cache-Control')).toBe('private, no-store')
    return { status: res.status, body: (await res.json()) as any }
  }
  const { body } = await more('kind=notes&after=' + YEAR + '-12-11')
  expect(body.next).toBeNull()
  expect(dayViewSchema.array().parse(body.days)).toMatchObject([
    {
      key: `${YEAR}-12-10`,
      slides: [{ under: { kind: 'memos', memos: [{ id: 'note-0' }] } }],
    },
  ])
  const { body: ten } = await more('kind=notes&after=' + YEAR + '-12-21')
  expect(ten.days).toHaveLength(10)
  expect(ten.next).toBe(`${YEAR}-12-11`)
  expect(
    (await more('kind=notes&q=note-3&after=' + YEAR + '-12-21')).body.days,
  ).toHaveLength(1)
  for (const wrong of ['', 'after=yesterday', 'after=2026-12-1'])
    expect((await more(wrong)).status).toBe(400)
})

test('F54-AC14, F54-AC15: Given a note on slides that were hidden and then came back, When the activity is opened, Then their names go and come with them, and the memo stays', async () => {
  await note('kept', noon(20))
  const set = (fields: Partial<typeof decks.$inferInsert>) =>
    drizzle(db).update(decks).set(fields).where(eq(decks.id, 'talk'))
  await set({ hidden_at: 1, hidden_by: 'operator', hidden_reason: 'test' })
  const hidden = await page('?kind=notes')
  expect(hidden).toContain('読めなくなりました')
  expect(hidden).toContain('kept')
  expect(hidden).not.toMatch(/The talk|Old|old-author|speaker/)
  await set({
    hidden_at: null,
    hidden_by: null,
    hidden_reason: null,
    paused_at: 1,
    public_deployment_id: null,
  })
  const gone = await page('?kind=notes')
  expect(gone).toContain('Old')
  expect(gone).toContain('@old-author')
  expect(gone).not.toMatch(/The talk|speaker/)
  expect(days(gone)).toEqual([
    // With the menu that such a note has.
    ['12月20日', { href: undefined, under: 'kept <b>&amp;⋯コピー削除' }],
  ])
  await set({ paused_at: null, public_deployment_id: version })
  expect(days(await page('?kind=notes'))).toEqual([
    ['12月20日', { href: '/@speaker/talk/3#notes', under: 'kept <b>&amp;' }],
  ])
})

test('F54-AC16: Given a reader with one note, When it can go from the page of all they did, Then what the page is for is there for then, and under one kind the way to the others', async () => {
  await createStickyNote(db, {
    id: 'only',
    userId: OWNER_ID,
    deck: {
      deckId: 'gone',
      slug: 'gone',
      title: 'Gone',
      authorHandle: 'nobody',
    },
    input: { note: 'Only', page: 1, color: 'yellow' },
    now: noon(20),
  })
  const after = async (query: string) =>
    /class="days-none".*?<\/div>/s.exec(await page(query))![0]
  const all = await after('')
  expect(all).toContain('ここに残ります')
  expect(all).toMatch(/href="\/"[^>]*>\s*スライドを見る/)
  const notes = await after('?kind=notes')
  expect(notes).toContain('付箋はまだありません。')
  expect(notes).toContain('絞り込みを解除')
})

test('F54-AC16: Given somebody who did nothing yet, When the activity is opened, Then it says what is kept here and leads to the top page', async () => {
  const html = await page()
  expect(html).toContain(
    'スライドに付箋を貼ると、貼った日ごとに、ここに残ります。',
  )
  expect(html).toMatch(/<a class="button-secondary" href="\/"/)
  expect(html).not.toContain('kind=notes')
})

test('F54-AC20, F54-AC17: Given one note, When another kind is asked for in English, Then the page says that there is none yet, and leads back to all of it', async () => {
  await note('first', noon(20))
  const html = await page('?kind=articles&lang=en')
  expect(html).toContain('You have no published articles yet.')
  expect(html).toMatch(/<a href="\/my\/activity"[^>]*>Clear filters<\/a>/)
  expect(html).toMatch(
    /<a[^>]* href="\/my\/activity\?kind=articles"[^>]* aria-current="true"[^>]*>(?:<!--.*?-->)?Articles/,
  )
})

test('F54-AC5: Given a note on a slide of another site, When the activity is opened, Then its cover may come from there', async () => {
  const images = async () =>
    /img-src [^;]*/.exec(
      (await request('/my/activity')).headers.get('Content-Security-Policy')!,
    )?.[0]
  await note('first', noon(20))
  expect(await images()).not.toMatch(/ https:( |$)/)
  await seedCommunity(db, {
    id: 9,
    handle: 'club',
    links: ['https://club.connpass.com/'],
    creator: INVITED_ID,
  })
  const url = 'https://slides.example/talk.html'
  await addExternalTalk(db, {
    communityId: 9,
    addedBy: INVITED_ID,
    title: 'Elsewhere',
    presenter: 'Guest',
    meetingUrl: 'https://club.connpass.com/event/1/',
    url,
    playerUrl: null,
    now: noon(1),
  })
  await createExternalNote(
    db,
    OWNER_ID,
    'outside',
    { url, title: 'Elsewhere', author: 'Guest' },
    { note: 'x', color: 'yellow' },
    noon(21),
  )
  expect(await images()).toMatch(/ https:$/)
  expect(days(await page())[0]).toEqual([
    '12月21日',
    { href: expect.stringMatching(/^\/view\//), under: '付箋 1 枚' },
  ])
})

test('F54-AC18: Given the address of the list of notes that was there before, When it is opened, Then it is not found, and the way back from a sign-in to a slide is', async () => {
  expect((await request('/my/sticky-notes')).status).toBe(404)
  const back = await request('/my/sticky-notes/new?slide=%2F%40speaker%2Ftalk')
  expect(back.status).toBe(303)
  const to = new URL(back.headers.get('Location')!, TEST_ORIGIN)
  expect(to.pathname).toBe('/login')
  expect(landingOf(to.searchParams.get('to')!)).toMatch(/^\/@speaker\/talk\b/)
})
