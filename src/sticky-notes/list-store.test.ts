import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import {
  accounts,
  decks,
  deployments,
  profiles,
  suspensions,
} from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { coloursOf } from '../decks/slide-colours'
import {
  INVITED_ID,
  OWNER_ID,
  resetTables,
  seedPublic,
  TEST_ORIGIN,
} from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'
import { listStickyNotesOfUser } from './list-store'
import { createExternalNote, createStickyNote } from './store'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const orm = drizzle(db)
beforeAll(() => applyMigrations(db))
beforeEach(async () => {
  await resetTables(db)
  await orm.insert(accounts).values([
    { user_id: OWNER_ID, handle: 'reader', created_at: 1 },
    { user_id: INVITED_ID, handle: 'live-author', created_at: 1 },
  ])
})
afterAll(() => platform.dispose())

const note = (deckId: string, userId = OWNER_ID) =>
  createStickyNote(db, {
    id: `${userId} on ${deckId}`,
    userId,
    deck: {
      deckId,
      slug: 'old-address',
      title: 'Snapshot title',
      authorHandle: 'snapshot-author',
    },
    input: { note: 'Memo', page: 3, color: 'green' },
    now: 123,
  })
const snapshot = {
  kind: 'gone',
  title: 'Snapshot title',
  author: 'snapshot-author',
} as const
/** What the reader is told of the slides of their notes. */
const slides = async () =>
  (await listStickyNotesOfUser(db, OWNER_ID, TEST_ORIGIN)).map(
    ({ slide, look }) => ({ slide, look }),
  )
const set = (deckId: string, fields: Partial<typeof decks.$inferInsert>) =>
  orm.update(decks).set(fields).where(eq(decks.id, deckId))
const TAKEN_DOWN = {
  hidden_at: 1,
  hidden_by: 'operator',
  hidden_reason: 'test',
}

test('F54-AC5: Given notes of two readers on the same slides, When one of them is read, Then only theirs are there, with the public version and the name of who spoke', async () => {
  const id = await seedPublic(db, 'talk', 1, 'The talk', INVITED_ID)
  await note('talk')
  await note('talk', INVITED_ID)
  const [only, ...others] = await listStickyNotesOfUser(
    db,
    OWNER_ID,
    TEST_ORIGIN,
  )
  expect(others).toEqual([])
  expect(only).toMatchObject({
    id: `${OWNER_ID} on talk`,
    page: 3,
    slide: { kind: 'readable', title: 'The talk', handle: 'live-author' },
    look: {
      kind: 'open',
      deckId: 'talk',
      slide: {
        title: 'The talk',
        href: '/@live-author/talk',
        cover: { kind: 'deployment', id },
        colours: coloursOf('talk'),
        ownCover: false,
        under: { name: '@live-author', href: '/@live-author' },
      },
    },
  })
  await orm.update(deployments).set({ cover_path: 'my cover.png' })
  await set('talk', { colours: 'matcha' })
  await orm.insert(profiles).values({ user_id: INVITED_ID, name: 'Hanako' })
  expect(await slides()).toMatchObject([
    {
      look: {
        slide: {
          colours: 'matcha',
          ownCover: true,
          under: { name: 'Hanako' },
        },
      },
    },
  ])
})

test('F54-AC14, F54-AC15: Given a note, When its slide is made private, hidden and published again, Then it first keeps what the slide was called, then nothing, and has it back in the end', async () => {
  const id = await seedPublic(db, 'talk', 1, 'The talk', INVITED_ID)
  await note('talk')
  const closed = { kind: 'closed' }
  await set('talk', { public_deployment_id: null })
  expect(await slides()).toEqual([{ slide: snapshot, look: closed }])
  await set('talk', TAKEN_DOWN)
  expect(await slides()).toEqual([{ slide: { kind: 'hidden' }, look: closed }])
  await set('talk', {
    hidden_at: null,
    hidden_by: null,
    hidden_reason: null,
    public_deployment_id: id,
  })
  expect(await slides()).toMatchObject([
    { slide: { kind: 'readable', title: 'The talk' }, look: { kind: 'open' } },
  ])
})

test('F54-AC14: Given notes on slides that were deleted, of an author who left and of one who is suspended, When they are read, Then each keeps what its slide was called, until the operator hides it', async () => {
  await orm
    .insert(accounts)
    .values({ user_id: '802', handle: 'departing', created_at: 1 })
  await seedPublic(db, 'withdrawn', 1, 'Withdrawn', '802')
  await seedPublic(db, 'deleted', 1, 'Deleted')
  await seedPublic(db, 'suspended', 1, 'Suspended', INVITED_ID)
  for (const deckId of ['withdrawn', 'deleted', 'suspended', 'never-there'])
    await note(deckId)
  await orm.delete(accounts).where(eq(accounts.user_id, '802'))
  await set('deleted', { deleted_at: 1, public_deployment_id: null })
  await orm.insert(suspensions).values({
    user_id: INVITED_ID,
    reason: 'test',
    suspended_at: 1,
    suspended_by: 'operator',
  })
  const gone = { slide: snapshot, look: { kind: 'closed' } }
  expect(await slides()).toEqual([gone, gone, gone, gone])
  await set('suspended', TAKEN_DOWN)
  expect(
    (await slides()).filter(({ slide }) => slide.kind === 'hidden'),
  ).toHaveLength(1)
})

test('F54-AC14: Given a note on a slide of another site that nobody lists any more, When it is read, Then it keeps what the slide was called and who spoke', async () => {
  const url = 'https://slides.example/talk'
  await createExternalNote(
    db,
    OWNER_ID,
    'outside',
    { url, title: 'External title', author: 'Guest speaker' },
    { note: 'Memo', color: 'green' },
    1,
  )
  expect(await slides()).toEqual([
    {
      slide: { kind: 'gone', title: 'External title', author: 'Guest speaker' },
      look: { kind: 'closed' },
    },
  ])
})
