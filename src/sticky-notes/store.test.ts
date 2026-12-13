import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import { decks, stickyNotes } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  createStickyNote,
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
  expect(await removeStickyNote(database, stranger)).toBe(false)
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
