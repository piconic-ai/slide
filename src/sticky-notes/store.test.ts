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

beforeAll(() => applyMigrations(database))
beforeEach(async () => {
  await db.delete(stickyNotes)
})
afterAll(() => platform.dispose())

test('Given several readers and decks, when listing, then only matching notes appear in page order', async () => {
  const first = await createStickyNote(database, creation)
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
  const later = await createStickyNote(database, {
    ...creation,
    id: 'a',
    input: { ...input, page: 4 },
    now: 11,
  })
  const tied = await createStickyNote(database, {
    ...creation,
    id: 'b',
    input: { ...input, page: 2 },
  })
  const pageless = await createStickyNote(database, {
    ...creation,
    id: 'whole',
    input: { ...input, page: null },
    now: 12,
  })
  const earlierPage = await createStickyNote(database, {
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
  const original = await createStickyNote(database, creation)
  const stranger = { ...owner, userId: 'bob' }
  expect(
    await updateStickyNote(database, {
      ...stranger,
      patch: { note: 'edited' },
      now: 20,
    }),
  ).toBeNull()
  expect(await removeStickyNote(database, stranger)).toEqual({ kind: 'none' })
  expect(await listStickyNotesOfDeck(database, listing)).toStrictEqual([
    original,
  ])
})

test('Given a stored note, when its owner edits it, then only the patched fields and update time change', async () => {
  const original = await createStickyNote(database, creation)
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
  const original = await createStickyNote(database, creation)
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
  expect(await removeStickyNote(database, owner)).toEqual({ kind: 'deleted' })
  expect(await removeStickyNote(database, owner)).toEqual({ kind: 'none' })
  expect(await listStickyNotesOfDeck(database, listing)).toEqual([])
})

test('Given a note on a deck, when the deck is deleted, then the note retains its page and snapshot', async () => {
  await db.insert(decks).values({
    id: deck.deckId,
    owner_user_id: 'bob',
    slug: deck.slug,
    created_at: 1,
  })
  const original = await createStickyNote(database, creation)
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
const again = { ...creation, id: 'second', input: { ...input, note: 'more' } }
const saveTwice = async () => {
  await createStickyNote(database, creation)
  const second = await createStickyNote(database, { ...again, now: 20 })
  for (const [id, note] of [
    ['first', 'diagram'],
    ['second', 'more'],
  ] as const)
    await createExternalNote(
      database,
      owner.userId,
      id + '-elsewhere',
      document,
      { note, color: 'red' },
      10,
    )
  return {
    second,
    onPage: await listStickyNotesOfDeck(database, listing),
    elsewhere: await listExternalNotes(database, owner.userId, document.url),
  }
}

test('F48-AC140: Given a note on a page and one on an external slide, when another is stuck there, then the first stays as it is, and comes back', async () => {
  const { second, onPage, elsewhere } = await saveTwice()
  expect(second).toMatchObject({ id: 'first', note: 'diagram', updatedAt: 10 })
  expect(onPage).toEqual([second])
  expect(elsewhere).toMatchObject([{ id: 'first-elsewhere', note: 'diagram' }])
})

test('F48-AC140: Given a memo that was written elsewhere since, when the one of before is emptied, then its note stays, and goes with the memo it has', async () => {
  const note = await createStickyNote(database, creation)
  expect(await removeStickyNote(database, owner, 'older')).toEqual({
    kind: 'there',
    note,
  })
  expect(await listStickyNotesOfDeck(database, listing)).toEqual([note])
  expect(await removeStickyNote(database, owner, 'diagram')).toEqual({
    kind: 'deleted',
  })
  expect(await listStickyNotesOfDeck(database, listing)).toEqual([])
})

test('F48-AC140: Given a memo that was written elsewhere since, when the one of before is changed, then the newer stays, and the same memo may come twice', async () => {
  const original = await createStickyNote(database, creation)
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

test('F48-AC8: Given a note of Alice, when Bob saves one under its id, then hers is not changed', async () => {
  const original = await createStickyNote(database, creation)
  await expect(
    createStickyNote(database, { ...again, id: owner.id, userId: 'bob' }),
  ).rejects.toThrow('neither added nor found')
  expect(await listStickyNotesOfDeck(database, listing)).toEqual([original])
})

test('F48-AC101: Given a database that no longer keeps one note a page, when a note is saved there again, then both are kept', async () => {
  const names = [
    'sticky_notes_one_per_deck_page',
    'sticky_notes_one_per_external',
  ]
  const { results: kept } = await database
    .prepare(
      "SELECT sql FROM sqlite_master WHERE type = 'index' AND name IN (?, ?)",
    )
    .bind(...names)
    .all<{ sql: string }>()
  expect(kept).toHaveLength(2)
  for (const name of names) await database.prepare(`DROP INDEX ${name}`).run()
  try {
    const { second, onPage, elsewhere } = await saveTwice()
    expect(second).toMatchObject({ id: 'second', note: 'more' })
    expect(onPage.map(({ note }) => note)).toEqual(['diagram', 'more'])
    expect(elsewhere.map(({ note }) => note)).toEqual(['diagram', 'more'])
  } finally {
    await db.delete(stickyNotes)
    for (const { sql } of kept) await database.prepare(sql).run()
  }
})
