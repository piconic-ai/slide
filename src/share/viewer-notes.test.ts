import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, expect, test } from 'vitest'
import server from '../app/routes'
import { decks, deployments } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  INVITED_ID,
  OWNER_ID,
  seedDeployment,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { createStickyNote, updateStickyNote } from '../sticky-notes/store'
import { getPlatformProxy } from '../test-platform'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env
let author: string
let reader: string

beforeAll(async () => {
  await applyMigrations(db)
  author = await signIn(env)
  reader = await signIn(env, 'reader', { id: INVITED_ID })
  await seedPublic(db, 'talk', 1, 'Talk')
  for (const [n, page] of [12, 2, null].entries())
    await createStickyNote(db, {
      id: 'note-' + page,
      userId: INVITED_ID,
      deck: {
        deckId: 'talk',
        slug: 'talk',
        title: 'Talk',
        authorHandle: 'owner',
      },
      input: { page, note: `Memo on ${page}`, color: 'yellow' },
      now: 10 + n,
    })
  await updateStickyNote(db, {
    userId: INVITED_ID,
    id: 'note-2',
    patch: { marked: true },
    now: 20,
  })
})
afterAll(() => platform.dispose())

const view = (path: string, cookie = '') =>
  server.fetch(
    new Request(TEST_ORIGIN + path, { headers: { Cookie: cookie } }),
    env,
  )

test('F48-AC137, F48-AC153, F48-AC8: Given a reader with notes on public slides, When they, another reader and a guest open them, Then only the page of the first makes room for notes, with a tab to them, and holds them in the order of the pages, and nothing may write it down', async () => {
  const own = await view('/@owner/talk/2', reader)
  expect(own.headers.get('Cache-Control')).toContain('private, no-store')
  const page = await own.text()
  expect(page).toMatch(/class="[^"]*slide-page"[^>]*data-notes=""/)
  // Those that were put away have no room from the first frame on (F48-AC157).
  const early = /<script src="[^"]*opened-slide-[^"]*"><\/script>/
  expect(page).toMatch(early)
  // Nothing is on the screen that could stay until this is whole (F53-AC17).
  expect(page).not.toContain('rel="expect"')
  for (const part of ['notes-away', 'notes-tabs'])
    expect(page).toMatch(new RegExp(`<div class="${part}"(?![^>]*hidden)`))
  const [none, two, twelve] = page.match(/<li[^>]*class="paper".*?<\/li>/gs)!
  expect(none).toMatch(/data-here.*Memo on null/s)
  expect(two).toMatch(/data-here.*data-marked.*Memo on 2/s)
  expect(twelve).not.toContain('data-here')
  expect(twelve).toContain('Memo on 12')
  expect(twelve).toContain('href="/@owner/talk/12"')

  for (const cookie of [author, '']) {
    const other = await view('/@owner/talk/2', cookie)
    expect(other.headers.get('Cache-Control')).toContain('no-cache')
    const html = await other.text()
    expect(html).not.toContain('data-notes')
    expect(html).not.toContain('Memo on')
    expect(html).not.toMatch(early)
    for (const part of ['notes-away', 'notes-tabs'])
      expect(new RegExp(`<div class="${part}"[^>]*hidden`).test(html)).toBe(
        cookie !== '',
      )
    // For the first note of who is signed in.
    expect(html.includes('class="papers"')).toBe(cookie !== '')
  }
})

test('F48-AC137: Given an author with a note on their public slides, When they look at a version that nobody else can see, Then no notes are there', async () => {
  await createStickyNote(db, {
    id: 'own',
    userId: OWNER_ID,
    deck: {
      deckId: 'talk',
      slug: 'talk',
      title: 'Talk',
      authorHandle: 'owner',
    },
    input: { page: 1, note: 'My own', color: 'yellow' },
    now: 30,
  })
  const newer = await seedDeployment(db, 'talk')
  await drizzle(db)
    .update(deployments)
    .set({ ready_at: 9 })
    .where(eq(deployments.id, newer))
  expect(await (await view('/@owner/talk', author)).text()).toContain('My own')
  const preview = await (await view('/@owner/talk?v=' + newer, author)).text()
  expect(preview).toContain('data-owner-launch')
  expect(preview).not.toMatch(/My own|class="papers"|data-notes/)
})

test('F53-AC4: Given a reader with notes on slides, When a list asks which have any, Then each is named once, until nobody can read it', async () => {
  const noted = async () => {
    const answer = await view('/api/sticky-notes/slides', reader)
    expect(answer.headers.get('Cache-Control')).toContain('no-store')
    return answer.json()
  }
  expect(await noted()).toEqual({ slides: ['/@owner/talk'] })
  await drizzle(db)
    .update(decks)
    .set({ hidden_at: 40 })
    .where(eq(decks.id, 'talk'))
  expect(await noted()).toEqual({ slides: [] })
})
