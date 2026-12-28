import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { getPlatformProxy } from '../../../test-platform'
import server from '../../../app/routes'
import { stickyNotes } from '../../../db/schema'
import { applyMigrations } from '../../../db/test-migrations'
import {
  INVITED_ID,
  OWNER_ID,
  seedDeck,
  seedDeployment,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../../../publication/test-support'
import type { StickyNoteView } from '../../../sticky-notes/note'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)
const db = drizzle(env.DB)
const prefix = '/api/sticky-notes'
const slide = '/bob/talk'
let alice: string
let bob: string
let carol: string

beforeAll(async () => {
  await applyMigrations(env.DB)
  alice = await signIn(env, 'alice')
  bob = await signIn(env, 'bob', { id: INVITED_ID })
  carol = await signIn(env, 'carol', { id: '999' })
  await seedPublic(env.DB, 'talk', 1, 'Talk', INVITED_ID)
  await seedDeck(env.DB, 'draft', INVITED_ID)
})
beforeEach(async () => {
  await db.delete(stickyNotes)
})
afterAll(() => platform.dispose())

function fetchPath(path: string, init?: RequestInit) {
  return server.fetch(new Request(new URL(path, TEST_ORIGIN), init), env)
}

async function api(
  method: string,
  path: string,
  cookie: string,
  body?: string,
  origin: string | null = TEST_ORIGIN,
  contentType = 'application/json',
) {
  const headers = new Headers()
  if (cookie) headers.set('Cookie', cookie)
  if (method !== 'GET' && origin !== null) headers.set('Origin', origin)
  if (body !== undefined) headers.set('Content-Type', contentType)
  const response = await fetchPath(prefix + path, { method, headers, body })
  expect(response.headers.get('Cache-Control')).toBe('private, no-store')
  return response
}

async function create(page: number | null, cookie = alice, path = slide) {
  const response = await api(
    'POST',
    path,
    cookie,
    JSON.stringify({ page, note: 'private memo' }),
  )
  expect(response.status).toBe(201)
  const { note } = await response.json<{ note: StickyNoteView }>()
  expect(note).toEqual({
    id: expect.any(String),
    kind: 'deck',
    page,
    note: 'private memo',
    color: 'yellow',
    marked: false,
    createdAt: expect.any(Number),
    updatedAt: expect.any(Number),
  })
  return note
}

async function expectList(
  path: string,
  cookie: string,
  notes: StickyNoteView[],
) {
  const response = await api('GET', path, cookie)
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ notes })
}

test('F48-AC8: Given a private note, when signed-out visitors call any endpoint, then each receives only a sign-in error', async () => {
  const note = await create(3)
  for (const [method, path, body] of [
    ['GET', slide],
    ['POST', slide, '{"page":1}'],
    ['PATCH', '/' + note.id, '{"note":"changed"}'],
    ['DELETE', '/' + note.id],
  ]) {
    const response = await api(method, path, '', body)
    expect(response.status).toBe(401)
    expect(await response.json()).toEqual({ error: 'Sign in as the owner' })
  }
  await expectList(slide, alice, [note])
})

test('F48-AC8: Given a private note, when another reader or the author lists or mutates it, then it is indistinguishable from a missing note', async () => {
  const note = await create(3)
  for (const cookie of [carol, bob]) {
    await expectList(slide, cookie, [])
    for (const id of [note.id, crypto.randomUUID()]) {
      for (const method of ['PATCH', 'DELETE']) {
        const response = await api(
          method,
          '/' + id,
          cookie,
          method === 'PATCH' ? '{"color":"green"}' : undefined,
        )
        expect(response.status).toBe(404)
        expect(await response.json()).toEqual({ error: 'Not found' })
      }
    }
  }
  await expectList(slide, alice, [note])
})

test('F48-AC161: Given a note, when its owner draws the marker and takes it away, then every later read says so', async () => {
  const note = await create(3)
  for (const marked of [true, false]) {
    const body = JSON.stringify({ marked })
    const response = await api('PATCH', '/' + note.id, alice, body)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ note: { ...note, marked } })
    await expectList(slide, alice, [{ ...note, marked }])
  }
})

test.each([3, null])(
  'F48-AC144: Given a sheet for page %s that is sent again, and a memo that another page has changed since, when each is kept, then no second note is stuck, what is there stays and comes back, and to send the same twice is no conflict',
  async (page) => {
    const id = crypto.randomUUID()
    const send = async (method: string, path: string, body: unknown) => {
      const response = await api(method, path, alice, JSON.stringify(body))
      const answer = await response.json<{ note: StickyNoteView }>()
      expect(answer.note.id).toBe(id)
      return [response.status, answer.note.note]
    }
    const stick = (memo: string) =>
      send('POST', slide, { id, page, note: memo })
    const change = (memo: string, was?: string) =>
      send('PATCH', '/' + id, { note: memo, was })
    expect(await stick('private memo')).toEqual([201, 'private memo'])
    expect(await stick('another')).toEqual([409, 'private memo'])
    expect(await stick('private memo')).toEqual([200, 'private memo'])
    const listed = await api('GET', slide, alice)
    expect(await listed.json()).toMatchObject({
      notes: [{ id, page, note: 'private memo' }],
    })
    expect(await change('newer', 'private memo')).toEqual([200, 'newer'])
    expect(await change('older', 'private memo')).toEqual([409, 'newer'])
    expect(await change('newer', 'private memo')).toEqual([200, 'newer'])
    // A page from before this rule does not say what it changed.
    expect(await change('last')).toEqual([200, 'last'])
  },
)

test.each([3, null])(
  'F48-AC101: Given a page (%s) that has a note, when others are stuck there, then all are kept, up to two hundred on the slides, and after that it is said that there is no room',
  async (page) => {
    const [first, second] = [await create(page), await create(page)]
    await expectList(slide, alice, [first, second])
    const [row] = await db.select().from(stickyNotes)
    for (let n = 0; n < 198; n++)
      await db.insert(stickyNotes).values({ ...row!, id: `${n}`, page: 9 })
    const body = JSON.stringify({ page, note: 'one more' })
    const response = await api('POST', slide, alice, body)
    expect(response.status).toBe(422)
    expect(await response.json()).toEqual({
      error: 'No more than 200 notes on the same slides',
    })
    expect(await db.select().from(stickyNotes)).toHaveLength(200)
    await create(page, carol)
  },
)

test('F48-AC8: Given a public viewer, when a reader adds a note, then its public cache policy and visible slide stay the same', async () => {
  const viewer = () => fetchPath('/@bob/talk')
  const before = await viewer()
  expect(before.status).toBe(200)
  const note = await create(3)
  const after = await viewer()
  expect(after.status).toBe(before.status)
  expect(after.headers.get('Cache-Control')).toBe(
    before.headers.get('Cache-Control'),
  )
  const page = await after.text()
  expect(page).toContain('Talk')
  expect(page).not.toContain(note.id)
  expect(page).not.toContain(note.note)
})

test('F48-AC13: Given a page-less note, when its owner edits and removes it, then it keeps its null page until removal', async () => {
  const original = await create(null)
  await expectList(slide, alice, [original])
  const edited = await api(
    'PATCH',
    '/' + original.id,
    alice,
    '{"color":"navy"}',
  )
  expect(edited.status).toBe(200)
  const { note } = await edited.json<{ note: StickyNoteView }>()
  expect(note).toEqual({
    ...original,
    color: 'navy',
    updatedAt: expect.any(Number),
  })
  await expectList(slide, alice, [note])
  const removed = await api('DELETE', '/' + note.id, alice)
  expect(removed.status).toBe(204)
  expect(await removed.text()).toBe('')
  await expectList(slide, alice, [])
})

test('F48-AC27, F48-AC4: Given notes on pages 12 and 13, when the author publishes a second version, then both retain their pages', async () => {
  await seedPublic(env.DB, 'versioned', 1, 'Version one', INVITED_ID)
  const path = '/bob/versioned'
  const first = await create(12, alice, path)
  const second = await create(13, alice, path)
  expect(second.id).not.toBe(first.id)
  const deploymentId = await seedDeployment(env.DB, 'versioned')
  const published = await fetchPath('/api/slides/versioned/publication', {
    method: 'POST',
    headers: {
      Cookie: bob,
      Origin: TEST_ORIGIN,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      action: 'publish',
      deploymentId,
      expectedRevision: 0,
    }),
  })
  expect(published.status).toBe(200)
  expect(await published.json()).toMatchObject({ result: 'applied' })
  const response = await api('GET', path, alice)
  expect(response.status).toBe(200)
  const { notes } = await response.json<{ notes: StickyNoteView[] }>()
  expect(notes).toHaveLength(2)
  expect(notes).toEqual(expect.arrayContaining([first, second]))
})

test('F48-AC8: Given invalid input or an unavailable slide, when a reader sends a request, then it fails without writing a row', async () => {
  for (const fields of [
    { page: 1, color: 'pink' },
    { page: 0 },
    { page: 10000 },
    { page: 1.5 },
    { page: '3' },
    { page: null, note: '😀'.repeat(301) },
    { page: 1, userId: INVITED_ID },
  ]) {
    expect(
      (await api('POST', slide, alice, JSON.stringify(fields))).status,
    ).toBe(400)
  }
  expect((await api('POST', slide, alice, '{')).status).toBe(400)
  for (const body of ['{}', '{']) {
    expect((await api('PATCH', '/missing', alice, body)).status).toBe(400)
  }
  for (const path of ['/bob/draft', '/bob/unknown']) {
    expect((await api('GET', path, alice)).status).toBe(404)
    expect((await api('POST', path, alice, '{"page":1}')).status).toBe(404)
  }
  expect(await db.select().from(stickyNotes)).toEqual([])
})

test('F48-AC8: Given a signed-in reader, when mutations lack a matching origin or carry a non-JSON payload, then the note stays unchanged', async () => {
  const note = await create(1)
  for (const origin of [null, 'https://other.example']) {
    expect((await api('POST', slide, alice, '{"page":1}', origin)).status).toBe(
      403,
    )
    expect(
      (await api('PATCH', '/' + note.id, alice, '{"note":"changed"}', origin))
        .status,
    ).toBe(403)
    expect(
      (await api('DELETE', '/' + note.id, alice, undefined, origin)).status,
    ).toBe(403)
  }
  expect(
    (await api('POST', slide, alice, '{"page":1}', TEST_ORIGIN, 'text/plain'))
      .status,
  ).toBe(415)
  await expectList(slide, alice, [note])
})

test('F48-AC27: Given two readers with notes, when the author deletes their slide, then both readers retain their notes', async () => {
  await seedPublic(env.DB, 'gone', 2, null, INVITED_ID)
  const path = '/bob/gone'
  const first = await create(4, alice, path)
  const second = await create(5, carol, path)
  const deleted = await fetchPath('/my/slides/gone/delete', {
    method: 'POST',
    headers: { Cookie: bob, Origin: TEST_ORIGIN },
    body: new URLSearchParams({ confirm: 'gone' }),
  })
  expect(deleted.status).toBe(303)
  expect((await api('GET', path, alice)).status).toBe(404)
  const rows = await db.select().from(stickyNotes)
  expect(rows).toHaveLength(2)
  for (const [note, userId] of [
    [first, OWNER_ID],
    [second, '999'],
  ] as const) {
    expect(rows).toContainEqual(
      expect.objectContaining({
        id: note.id,
        user_id: userId,
        deck_id: 'gone',
        slide_title: 'gone',
        author_handle: 'bob',
        slide_slug: 'gone',
        note: note.note,
      }),
    )
  }
})

test('Given a new note whose body fails its schema, when it is sent, then the 400 names the field without echoing the value', async () => {
  const response = await api(
    'POST',
    slide,
    alice,
    JSON.stringify({ page: 1, color: 'secret-colour' }),
  )
  expect(response.status).toBe(400)
  const body = await response.json<{ error: string; issues: unknown }>()
  expect(body).toMatchObject({
    error: 'Validation failed',
    issues: [{ slot: 'json', issues: [{ path: 'color' }] }],
  })
  expect(JSON.stringify(body)).not.toContain('secret-colour')
  const malformed = await api('POST', slide, alice, '{')
  expect(malformed.status).toBe(400)
  expect(await malformed.text()).toBe('Malformed JSON in request body')
  expect(await db.select().from(stickyNotes)).toEqual([])
})
