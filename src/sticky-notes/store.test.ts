import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import { decks, stickyNotes } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import type { UpdateStickyNote } from './note'
import {
  createExternalNote,
  createStickyNote,
  listExternalNotes,
  listStickyNotesOfDeck,
  removeStickyNote,
  updateStickyNote,
} from './store'

const platform = await getPlatformProxy<Env>({ persist: false })
const database = platform.env.DB
const db = drizzle(database)
const deck = {
  deckId: 'slides',
  slug: 'talk',
  title: 'My Talk',
  authorHandle: 'bob',
}
const owner = { userId: 'alice', id: 'first' }
const input = { note: 'diagram', color: 'red', page: 3 } as const
const creation = { ...owner, deck, input, now: 10 }
const listing = { userId: owner.userId, deckId: deck.deckId }
async function stick(given: Parameters<typeof createStickyNote>[1]) {
  const stuck = await createStickyNote(database, given)
  if (stuck.kind === 'full') throw new Error('There is no room for it')
  return stuck.note
}

beforeAll(() => applyMigrations(database))
beforeEach(async () => {
  await db.delete(stickyNotes)
})
afterAll(() => platform.dispose())

test('Given several readers and decks, when listing, then only matching notes appear in page order', async () => {
  const first = await stick(creation)
  expect(first).toStrictEqual({
    id: owner.id,
    kind: 'deck',
    page: 3,
    color: 'red',
    marked: false,
    note: 'diagram',
    createdAt: 10,
    updatedAt: 10,
  })
  const later = await stick({
    ...creation,
    id: 'a',
    input: { ...input, page: 4 },
    now: 11,
  })
  const tied = await stick({
    ...creation,
    id: 'b',
    input: { ...input, page: 2 },
  })
  const pageless = await stick({
    ...creation,
    id: 'whole',
    input: { ...input, page: null },
    now: 12,
  })
  const earlierPage = await stick({
    ...creation,
    id: 'intro',
    input: { ...input, page: 1 },
    now: 13,
  })
  await createStickyNote(database, {
    ...creation,
    id: 'other-reader',
    userId: 'bob',
  })
  await createStickyNote(database, {
    ...creation,
    id: 'other-deck',
    deck: { ...deck, deckId: 'other' },
  })

  expect(await listStickyNotesOfDeck(database, listing)).toStrictEqual([
    pageless,
    earlierPage,
    tied,
    first,
    later,
  ])
})

test("Given Alice's note, when Bob updates or removes it, then both miss and Alice keeps it", async () => {
  const original = await stick(creation)
  const stranger = { ...owner, userId: 'bob' }
  expect(
    await updateStickyNote(database, {
      ...stranger,
      patch: { note: 'edited' },
      now: 20,
    }),
  ).toBeNull()
  expect(await removeStickyNote(database, stranger)).toBe(false)
  expect(await listStickyNotesOfDeck(database, listing)).toStrictEqual([
    original,
  ])
})

test('Given a stored note, when its owner edits it, then only the patched fields and update time change', async () => {
  const original = await stick(creation)
  const [before] = await db.select().from(stickyNotes)
  const patch = { note: '', color: 'navy' } as const
  expect(
    await updateStickyNote(database, { ...owner, patch, now: 20 }),
  ).toStrictEqual({
    ...original,
    ...patch,
    updatedAt: 20,
  })
  expect(await db.select().from(stickyNotes)).toStrictEqual([
    { ...before, ...patch, updated_at: 20 },
  ])
  expect(
    await updateStickyNote(database, {
      ...owner,
      patch: { note: 'again' },
      now: 30,
    }),
  ).toStrictEqual({
    ...original,
    color: 'navy',
    note: 'again',
    updatedAt: 30,
  })
})

test('F48-AC120: Given a note, when its owner marks it, edits it and takes the marker away, then only the edit makes it newer, and nobody else can mark it', async () => {
  const original = await stick(creation)
  const patch = (patch: UpdateStickyNote, now: number, userId = owner.userId) =>
    updateStickyNote(database, { ...owner, userId, patch, now })
  const marked = { ...original, marked: true }
  expect(await patch({ marked: true }, 20)).toStrictEqual(marked)
  expect(await patch({ marked: false }, 21, 'bob')).toBeNull()
  expect(await db.select().from(stickyNotes)).toMatchObject([
    { marked_at: 20, updated_at: 10 },
  ])
  const edited = { ...marked, note: 'again', updatedAt: 30 }
  expect(await patch({ note: 'again' }, 30)).toStrictEqual(edited)
  expect(await patch({ marked: false }, 40)).toStrictEqual({
    ...edited,
    marked: false,
  })
  expect(await patch({ note: 'both', marked: true }, 50)).toStrictEqual({
    ...edited,
    note: 'both',
    updatedAt: 50,
  })
  expect(await listStickyNotesOfDeck(database, listing)).toMatchObject([
    { note: 'both', marked: true },
  ])
})

test('Given a note, when its owner removes it twice, then only the first removal succeeds', async () => {
  await createStickyNote(database, creation)
  expect(await removeStickyNote(database, owner)).toBe(true)
  expect(await removeStickyNote(database, owner)).toBe(false)
  expect(await listStickyNotesOfDeck(database, listing)).toEqual([])
})

test('Given a note on a deck, when the deck is deleted, then the note retains its page and snapshot', async () => {
  await db.insert(decks).values({
    id: deck.deckId,
    owner_user_id: 'bob',
    slug: deck.slug,
    created_at: 1,
  })
  const original = await stick(creation)
  await db.delete(decks).where(eq(decks.id, deck.deckId))
  expect(await listStickyNotesOfDeck(database, listing)).toStrictEqual([
    original,
  ])
  expect(await db.select().from(stickyNotes)).toMatchObject([
    {
      deck_id: deck.deckId,
      slide_slug: deck.slug,
      slide_title: deck.title,
      author_handle: deck.authorHandle,
    },
  ])
})

const document = {
  url: 'https://slides.example/talk',
  title: 'Elsewhere',
  author: 'Carol',
}
test('F48-AC144: Given a memo that was written elsewhere since, when the one of before is changed, then the newer stays, and the same memo may come twice', async () => {
  const original = await stick(creation)
  const write = (note: string, was: string, now: number) =>
    updateStickyNote(database, { ...owner, patch: { note, was }, now })
  const newer = { ...original, note: 'newer', updatedAt: 20 }
  expect(await write('newer', 'diagram', 20)).toStrictEqual(newer)
  expect(await write('older', 'diagram', 30)).toStrictEqual(newer)
  expect(await listStickyNotesOfDeck(database, listing)).toStrictEqual([newer])
  // Its first answer was lost.
  expect(await write('newer', 'diagram', 40)).toMatchObject({ note: 'newer' })
  expect(await write('last', 'newer', 50)).toMatchObject({ note: 'last' })
})

test('F48-AC8: Given a note of Alice, when Bob saves one under its id, then hers is not changed, and he learns nothing of it', async () => {
  const original = await stick(creation)
  expect(
    await createStickyNote(database, { ...creation, userId: 'bob' }),
  ).toEqual({ kind: 'full' })
  expect(await listStickyNotesOfDeck(database, listing)).toEqual([original])
})

/** The notes of Alice on some slides of the service, and on those of another site. */
const places = [
  {
    stick: (id: string, note = id, userId = owner.userId) =>
      createStickyNote(database, {
        ...creation,
        id,
        userId,
        input: { ...input, note },
      }),
    list: () => listStickyNotesOfDeck(database, listing),
  },
  {
    stick: (id: string, note = id, userId = owner.userId) =>
      createExternalNote(
        database,
        userId,
        id,
        document,
        { note, color: 'red' },
        10,
      ),
    list: () => listExternalNotes(database, owner.userId, document.url),
  },
]

test('F48-AC101: Given a page and some slides that tell none, when notes are stuck there within one second, then all are kept, in the order they were stuck', async () => {
  for (const { stick, list } of places) {
    for (const id of ['b', 'c', 'a'])
      expect(await stick(id)).toMatchObject({ kind: 'new' })
    expect((await list()).map(({ note }) => note)).toEqual(['b', 'c', 'a'])
    await db.delete(stickyNotes)
  }
})

test('F48-AC144: Given a sheet whose answer was lost, when it is sent again, then no second note is stuck, and the first stays as it is', async () => {
  for (const { stick, list } of places) {
    await stick('sheet', 'Memo')
    for (const memo of ['Memo', 'Memo and more'])
      expect(await stick('sheet', memo)).toMatchObject({
        kind: 'there',
        note: { note: 'Memo' },
      })
    expect(await list()).toHaveLength(1)
    await db.delete(stickyNotes)
  }
})

test('F48-AC144: Given a note on some slides, when one with its ID is stuck on others, then it is not taken for that one', async () => {
  const [here, elsewhere] = places
  for (const [at, other] of [
    [here!, elsewhere!],
    [elsewhere!, here!],
  ] as const) {
    await at.stick('sheet', 'Memo')
    expect(await other.stick('sheet', 'Memo')).toEqual({ kind: 'full' })
    expect(await other.list()).toEqual([])
    await db.delete(stickyNotes)
  }
})

test('F48-AC101: Given slides with two hundred notes, when one more is stuck, then it is not kept, but for other slides, for another reader and once one is gone it is', async () => {
  const [here, elsewhere] = places
  for (const [at, other] of [
    [here!, elsewhere!],
    [elsewhere!, here!],
  ] as const) {
    for (let n = 1; n < 200; n++) await at.stick(`${n}`)
    // Two at once, and room for one.
    const last = await Promise.all([at.stick('200'), at.stick('201')])
    expect(last.map(({ kind }) => kind).sort()).toEqual(['full', 'new'])
    expect(await at.list()).toHaveLength(200)
    expect(await at.stick('1')).toMatchObject({ kind: 'there' })
    expect(await at.stick('of-bob', 'Memo', 'bob')).toMatchObject({
      kind: 'new',
    })
    expect(await other.stick('other')).toMatchObject({ kind: 'new' })
    await removeStickyNote(database, { ...owner, id: '1' })
    expect(await at.stick('1')).toMatchObject({ kind: 'new' })
    await db.delete(stickyNotes)
  }
}, 30_000)
