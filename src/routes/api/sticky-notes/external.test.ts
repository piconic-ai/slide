import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from '../../../test-platform'
import { listStickyNotesOfUser } from '../../../sticky-notes/list-store'
import server from '../../../app/routes'
import { hideExternalTalk } from '../../../operator/store'
import { addExternalTalk } from '../../../communities/external-talk-store'
import { seedCommunity } from '../../../communities/test-communities'
import {
  decks,
  externalSlides,
  externalTalks,
  profiles,
  stickyNotes,
} from '../../../db/schema'
import { applyMigrations } from '../../../db/test-migrations'
import {
  OWNER_ID,
  TEST_ORIGIN,
  seedDeck,
  signIn,
  testEnv,
} from '../../../publication/test-support'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)
const db = drizzle(env.DB)
const source = 'https://slides.example.org/talk'
const variant = 'http://www.SLIDES.example.org/talk/'
const view = '/view/slides.example.org/talk'
const author = '/@writer/slides.example.org/talk'
let reader: string
let writer: string
beforeAll(async () => {
  await applyMigrations(env.DB)
  writer = await signIn(env, 'writer')
  reader = await signIn(env, 'reader', { id: '222' })
  await seedCommunity(env.DB, {
    id: 1,
    handle: 'conf',
    links: ['https://events.openwebconf.org/'],
  })
})
afterAll(() => platform.dispose())

function request(path: string, cookie: string, method = 'GET', body?: unknown) {
  const headers: Record<string, string> = {}
  if (cookie) headers.Cookie = cookie
  if (method !== 'GET') {
    headers.Origin = TEST_ORIGIN
    headers['Content-Type'] = 'application/json'
  }
  return server.fetch(
    new Request(new URL(path, TEST_ORIGIN), {
      method,
      headers,
      body: JSON.stringify(body),
    }),
    env,
  )
}
const getNotes = (key: string, cookie = reader) =>
  request('/api/sticky-notes/external?key=' + encodeURIComponent(key), cookie)
const post = (key: string, extra: object = {}) =>
  request('/api/sticky-notes/external', reader, 'POST', {
    key,
    note: 'reader memo',
    ...extra,
  })
async function listTalk() {
  const result = await addExternalTalk(env.DB, {
    communityId: 1,
    addedBy: OWNER_ID,
    now: 20,
    meetingUrl: 'https://events.openwebconf.org/day',
    url: variant,
    title: 'Organizer title',
    presenter: 'Guest speaker',
    playerUrl: null,
  })
  if (result.kind !== 'added') throw new Error('Expected an added listing')
  return result.id
}
async function controls(path: string) {
  const page = await server.fetch(
    new Request(new URL(path, TEST_ORIGIN), { headers: { Cookie: reader } }),
    env,
  )
  expect(page.status).toBe(200)
  const html = await page.text()
  expect(html).toContain('sticky-trigger')
  expect(html).not.toContain('viewer-sticky-notes')
  const guest = await server.fetch(new Request(new URL(path, TEST_ORIGIN)), env)
  expect(guest.status).toBe(200)
  expect(await guest.text()).toContain('data-login-prompt="sticky"')
}

/** The page has the note of who wrote it, and nobody else's. */
async function holdsNote(path: string) {
  for (const cookie of [reader, writer, '']) {
    const html = await (await request(path, cookie)).text()
    const isTheirs = cookie === reader
    expect(html.includes('reader memo')).toBe(isTheirs)
    expect(/slide-page"[^>]*data-notes/.test(html)).toBe(isTheirs)
    // Slides that only a community has listed have no menu to put notes away with.
    // Those of somebody have one for all, and for them it is shown with a note.
    const isListed = path.startsWith('/view/')
    expect(html.includes('data-notes="stay"')).toBe(isTheirs && isListed)
    const entry = /<div class="notes-away"[^>]*>/.exec(html)?.[0]
    expect(entry !== undefined).toBe(cookie !== '' && !isListed)
    if (entry) expect(entry.includes('hidden')).toBe(!isTheirs)
    // A list that leads here opens it beside the note (F53-AC4).
    const noted = await request('/api/sticky-notes/slides', cookie)
    if (cookie)
      expect(await noted.json()).toEqual({ slides: isTheirs ? [path] : [] })
    else expect(noted.status).toBe(401)
  }
}

test('F48-AC105 F48-AC137 F48-AC14 F48-AC15 F48-AC28 F48-AC93 Given a listed source, when claimed, withdrawn, removed and listed again, then both entrances retain the same private notes', async () => {
  const listingId = await listTalk()
  await controls(view)
  await controls('/view/www.SLIDES.example.org/talk/')
  const id = crypto.randomUUID()
  const created = await post(variant, { id })
  expect(created.status).toBe(201)
  const { note: original } = await created.json<{ note: { id: string } }>()
  expect(original.id).toBe(id)
  const looks = async () =>
    (await listStickyNotesOfUser(env.DB, '222', TEST_ORIGIN)).map(
      (row) => row.look,
    )
  expect(await looks()).toMatchObject([
    {
      kind: 'open',
      slide: { cover: { kind: 'external-talk', id: listingId } },
    },
  ])
  const lookup = await getNotes(source, '')
  expect(lookup.status).toBe(401)
  expect(lookup.headers.get('Cache-Control')).toBe('private, no-store')
  expect(await lookup.json()).toEqual({ error: 'Sign in as the owner' })
  expect(await (await getNotes(source, writer)).json()).toEqual({ notes: [] })
  await holdsNote(view)
  await seedDeck(env.DB, 'registered')
  await db.insert(externalSlides).values({
    deck_id: 'registered',
    source_url: source,
    normalized_url: source,
    title: 'Author title',
    original_title: 'Author title',
    published_at: 10,
    cover_expires_at: Date.now() + 86400000,
    frame_refusal: 'x-frame-options',
  })
  expect((await request(view, reader)).headers.get('Location')).toBe(author)
  await controls(author)
  await holdsNote(author)
  // One of the other entrance is there, and is not written over (F48-AC144).
  const again = await post(source, { id, note: 'another memo' })
  expect(again.status).toBe(409)
  expect(await again.json()).toEqual({ note: original })
  const updated = await request(
    '/api/sticky-notes/' + original.id,
    reader,
    'PATCH',
    { note: 'revised reader memo', was: 'reader memo', color: 'green' },
  )
  expect(updated.status).toBe(200)
  for (const key of [source, variant]) {
    const response = await getNotes(key)
    expect(response.status).toBe(200)
    const { notes } = await response.json<{ notes: object[] }>()
    expect(notes).toHaveLength(1)
    for (const note of notes) {
      expect(note).toMatchObject({
        id: original.id,
        kind: 'external',
        note: 'revised reader memo',
        color: 'green',
      })
      expect(note).not.toHaveProperty('page')
    }
  }
  const rows = await db.select().from(stickyNotes)
  expect(rows.map((row) => row.external_url)).toEqual([source])
  const list = async () =>
    (await request('/my/activity?kind=notes', reader)).text()
  const claimed = {
    title: 'Author title',
    href: author,
    cover: null,
    under: { name: '@writer', href: '/@writer' },
  }
  expect(await looks()).toMatchObject([{ kind: 'open', slide: claimed }])
  // As in every other list: the name and the colors that its author chose.
  await db.insert(profiles).values({ user_id: OWNER_ID, name: 'Hanako' })
  await db
    .update(decks)
    .set({ colours: 'matcha' })
    .where(eq(decks.id, 'registered'))
  expect(await looks()).toMatchObject([
    {
      slide: {
        ...claimed,
        colours: 'matcha',
        under: { name: 'Hanako', href: '/@writer' },
      },
    },
  ])
  const claimedList = await list()
  expect(claimedList).toContain('href="' + author + '#notes"')
  expect(claimedList).toContain('aria-label="Author title"')
  for (const word of ['hanako', '@writer'])
    expect(
      await (
        await request('/my/activity?q=' + encodeURIComponent(word), reader)
      ).text(),
    ).toContain('revised reader memo')
  await db
    .update(decks)
    .set({ hidden_at: 80 })
    .where(eq(decks.id, 'registered'))
  expect((await post(source)).status).toBe(404)
  const withheld = await list()
  expect(withheld).not.toContain('Author title')
  expect(withheld).not.toContain('Organizer title')
  expect(withheld).toContain('reader memo')
  expect(await db.select().from(stickyNotes)).toHaveLength(1)
  // The takedown is lifted, so releasing the registration only makes it gone.
  await db
    .update(decks)
    .set({ hidden_at: null })
    .where(eq(decks.id, 'registered'))
  await db.update(externalSlides).set({ released_at: 90 })
  expect((await request(view, reader)).status).toBe(200)
  await db.update(externalTalks).set({ hidden_at: 91 })
  expect((await getNotes(source)).status).toBe(404)
  expect(await list()).not.toContain('Organizer title')
  await db.delete(externalTalks)
  const gone = await list()
  expect(gone).toContain('読めなくなりました')
  expect(gone).toContain('reader memo')
  expect(gone).toMatch(/Organizer title|Author title/u)
  expect(gone).toMatch(/role="menuitem"(?:(?!<\/button>).)*削除/s)
  expect(gone).not.toContain('href="' + view)
  await listTalk()
  expect(await list()).toContain('href="' + view + '#notes"')
  expect(rows[0]!.id).toBe(id)
  expect(
    (await request('/api/sticky-notes/' + id, writer, 'DELETE')).status,
  ).toBe(404)
  expect(
    (
      await request('/api/sticky-notes/' + id, reader, 'PATCH', {
        color: 'green',
      })
    ).status,
  ).toBe(200)
  expect(
    (await request('/api/sticky-notes/' + id, reader, 'DELETE')).status,
  ).toBe(204)
})
test('F48-AC14 Given an unknown source or invalid memo, when posted, then no note is written', async () => {
  const before = await db.select().from(stickyNotes)
  expect((await post('https://absent.example/a')).status).toBe(404)
  expect((await post(source, { page: null })).status).toBe(400)
  expect((await post(source, { note: '🌱'.repeat(301) })).status).toBe(400)
  expect(await db.select().from(stickyNotes)).toEqual(before)
})

test('F48-AC28 Given a listing the operator took down, when it is later deleted, then the list still hides its title and presenter', async () => {
  const other = 'https://slides.example.org/taken-down'
  const added = await addExternalTalk(env.DB, {
    communityId: 1,
    addedBy: OWNER_ID,
    now: 30,
    meetingUrl: 'https://events.openwebconf.org/day',
    url: other,
    title: 'Secret organizer title',
    presenter: 'Secret presenter',
    playerUrl: null,
  })
  if (added.kind !== 'added') throw new Error('listing was not added')
  expect((await post(other, { note: 'taken-down memo' })).status).toBe(201)
  expect(await hideExternalTalk(env.DB, added.id, 40)).toBe(true)
  await db.delete(externalTalks).where(eq(externalTalks.id, added.id))
  const html = await (await request('/my/activity?kind=notes', reader)).text()
  expect(html).not.toContain('Secret organizer title')
  expect(html).not.toContain('Secret presenter')
  expect(await hideExternalTalk(env.DB, 999999, 41)).toBe(false)
})
test('F48-AC14 Given an oversized key, when posted or read, then it is refused without a write', async () => {
  const key = 'https://slides.example.org/' + 'a'.repeat(3000)
  expect((await post(key)).status).toBe(400)
  expect((await getNotes(key)).status).toBe(404)
})

test("F48-AC28 Given an operator took down an author's registered slide, when the author releases it, then the list still hides its title and author", async () => {
  const url = 'https://slides.example.org/registered-taken-down'
  await seedDeck(env.DB, 'takendown')
  await db.insert(externalSlides).values({
    deck_id: 'takendown',
    source_url: url,
    normalized_url: url,
    title: 'Registered secret title',
    original_title: 'Registered secret title',
    published_at: 10,
    cover_expires_at: Date.now() + 86400000,
    frame_refusal: 'x-frame-options',
  })
  expect((await post(url, { note: 'registered memo' })).status).toBe(201)
  await db
    .update(decks)
    .set({ hidden_at: 50, hidden_by: 'operator', hidden_reason: 'test' })
    .where(eq(decks.id, 'takendown'))
  await db
    .update(externalSlides)
    .set({ released_at: 60 })
    .where(eq(externalSlides.deck_id, 'takendown'))
  const html = await (await request('/my/activity?kind=notes', reader)).text()
  expect(html).not.toContain('Registered secret title')
  expect((await getNotes(url)).status).toBe(404)
})
