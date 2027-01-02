import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { keepArticle } from '../articles/store'
import { followCommunity } from '../communities/follow-store'
import {
  resetCommunities,
  seedCommunity,
  seedTalkLink,
} from '../communities/test-communities'
import {
  accounts,
  articles,
  communities,
  decks,
  deployments,
  events,
  externalSlides,
  profiles,
  suspensions,
} from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { follow } from '../follows/store'
import {
  INVITED_ID,
  OWNER_ID,
  seedDeck,
  seedPublic,
  TEST_ORIGIN,
} from '../publication/test-support'
import { createExternalNote, createStickyNote } from '../sticky-notes/store'
import { getPlatformProxy } from '../test-platform'
import { readDeeds } from './activity-store'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const orm = drizzle(db)
beforeAll(() => applyMigrations(db))
beforeEach(async () => {
  await resetCommunities(db)
  await orm.insert(accounts).values(
    [
      { user_id: OWNER_ID, handle: 'me' },
      { user_id: INVITED_ID, handle: 'speaker' },
      { user_id: '55', handle: 'banned' },
    ].map((account) => ({ ...account, created_at: 1 })),
  )
})
afterAll(() => platform.dispose())

const read = () => readDeeds(db, { userId: OWNER_ID, origin: TEST_ORIGIN })
const note = (deckId: string, userId = OWNER_ID) =>
  createStickyNote(db, {
    id: `${userId} on ${deckId}`,
    userId,
    deck: { deckId, slug: deckId, title: deckId, authorHandle: 'speaker' },
    input: { note: 'Memo', page: 1, color: 'yellow' },
    now: 50,
  })

test('F54-AC2: Given two people who both did things, When one of them reads what they did, Then nothing of the other is there', async () => {
  await seedPublic(db, 'mine', 100, 'Mine')
  await seedPublic(db, 'theirs', 200, 'Theirs', INVITED_ID)
  await note('theirs')
  await note('mine', INVITED_ID)
  await follow(db, { follower: OWNER_ID, followee: INVITED_ID, now: 300 })
  await follow(db, { follower: INVITED_ID, followee: OWNER_ID, now: 400 })
  const { deeds } = await read()
  expect(deeds.notes.map(({ id }) => id)).toEqual([`${OWNER_ID} on theirs`])
  expect(deeds.slides).toMatchObject([
    { deckId: 'mine', at: 100, articleAt: null, handle: 'me' },
  ])
  expect(deeds.follows).toEqual([
    {
      kind: 'person',
      at: 300,
      name: 'speaker',
      handle: 'speaker',
      picture: expect.any(String),
    },
  ])
})

test('F54-AC19: Given slides with and without an article, When some are taken back, Then only what everybody can see now is there, on the day it first was', async () => {
  const article = (
    deckId: string,
    status: 'draft' | 'published',
    now: number,
  ) => keepArticle(db, { deckId, body: 'Text', status, citations: [], now })
  for (const id of ['written', 'drafted', 'paused', 'hidden'])
    await seedPublic(db, id, 100, id)
  await seedDeck(db, 'unpublished', OWNER_ID)
  await article('written', 'published', 120)
  await article('written', 'published', 140)
  // A version that came later changes no day.
  await orm.update(deployments).set({ ready_at: 500 })
  await article('drafted', 'draft', 120)
  await article('unpublished', 'published', 120)
  await orm
    .update(decks)
    .set({ public_deployment_id: null, paused_at: 1 })
    .where(eq(decks.id, 'paused'))
  await orm
    .update(decks)
    .set({ hidden_at: 1, hidden_by: 'operator', hidden_reason: 'test' })
    .where(eq(decks.id, 'hidden'))
  const told = async () =>
    (await read()).deeds.slides
      .map(({ deckId, at, articleAt }) => [deckId, at, articleAt])
      .toSorted()
  expect(await told()).toEqual([
    ['drafted', 100, null],
    ['written', 100, 120],
  ])
  // One published before anybody kept when.
  await orm
    .update(articles)
    .set({ first_published_at: null })
    .where(eq(articles.deck_id, 'written'))
  expect(await told()).toContainEqual(['written', 100, null])
})

test('F54-AC7: Given people and a community that are followed, When one person is suspended, Then the others are there with their names, and the one is not', async () => {
  await seedCommunity(db, {
    id: 7,
    handle: 'club',
    name: 'The Club',
    links: ['https://club.connpass.com/'],
    // Who makes a community follows it.
    creator: INVITED_ID,
  })
  await orm.insert(profiles).values({ user_id: INVITED_ID, name: 'Hanako' })
  await follow(db, { follower: OWNER_ID, followee: INVITED_ID, now: 300 })
  await follow(db, { follower: OWNER_ID, followee: '55', now: 301 })
  await followCommunity(db, { userId: OWNER_ID, communityId: 7, now: 302 })
  await orm.insert(suspensions).values({
    user_id: '55',
    reason: 'test',
    suspended_at: 1,
    suspended_by: 'operator',
  })
  const names = async () =>
    (await read()).deeds.follows.map(({ kind, at, name, handle, picture }) => [
      kind,
      at,
      name,
      handle,
      picture?.split('?')[0] ?? null,
    ])
  expect(await names()).toEqual([
    ['person', 300, 'Hanako', 'speaker', `/avatars/${INVITED_ID}`],
    ['community', 302, 'The Club', 'club', null],
  ])
  await orm.update(communities).set({ logo_at: 5 })
  expect((await names()).at(-1)?.at(-1)).toMatch(/^\//)
})

test('F54-AC4: Given noted slides of other people, When their links name events, Then each noted slide says where it was presented, by the first link that has a name, or else by the first of all', async () => {
  for (const id of ['first', 'second', 'third', 'unnoted'])
    await seedPublic(db, id, 100, id, INVITED_ID)
  const link = (deckId: string, event: number) =>
    seedTalkLink(db, {
      deckId,
      owner: INVITED_ID,
      url: `https://club.connpass.com/event/${event}/`,
    })
  await link('first', 1)
  await link('first', 2)
  await link('first', 3)
  await link('third', 1)
  await link('unnoted', 2)
  await orm.update(events).set({ name: 'Night 2' }).where(eq(events.ref, '2'))
  await orm.update(events).set({ name: 'Night 3' }).where(eq(events.ref, '3'))
  await note('first')
  await note('second')
  await note('third')
  const { presentedAt } = await read()
  const known = [...presentedAt].toSorted(([a], [b]) => a.localeCompare(b))
  expect(known).toEqual([
    [
      'first',
      {
        name: 'Night 2',
        url: expect.stringContaining('event/2'),
        // Its page names the one before that by its site.
        isFirst: false,
      },
    ],
    [
      'third',
      { name: '', url: expect.stringContaining('event/1'), isFirst: true },
    ],
  ])
})

test('F54-AC4, F54-AC14: Given a note on slides that an author registered from another site, When the author is suspended and then the slides are hidden, Then the gathering is known, the note first keeps what the slides were called and then nothing', async () => {
  const url = 'https://slides.example/talk.html'
  await seedDeck(db, 'registered', INVITED_ID)
  await orm.insert(externalSlides).values({
    deck_id: 'registered',
    source_url: url,
    normalized_url: url,
    title: 'Elsewhere',
    published_at: 1,
  })
  await seedTalkLink(db, {
    deckId: 'registered',
    owner: INVITED_ID,
    url: 'https://club.connpass.com/event/4/',
  })
  await orm.update(events).set({ name: 'Night 4' })
  await createExternalNote(
    db,
    OWNER_ID,
    'outside',
    { url, title: 'Old title', author: '@old-handle' },
    { note: 'Memo', color: 'yellow' },
    50,
  )
  const seen = async () => {
    const { deeds, presentedAt } = await read()
    const { slide, look } = deeds.notes[0]!
    const deckId = look.kind === 'open' && look.deckId
    return { slide, place: deckId && presentedAt.get(deckId)?.name }
  }
  expect(await seen()).toMatchObject({
    slide: { kind: 'readable', title: 'Elsewhere', author: '@speaker' },
    place: 'Night 4',
  })
  await orm.insert(suspensions).values({
    user_id: INVITED_ID,
    reason: 'test',
    suspended_at: 1,
    suspended_by: 'operator',
  })
  expect(await seen()).toEqual({
    slide: { kind: 'gone', title: 'Old title', author: '@old-handle' },
    place: false,
  })
  const deck = eq(decks.id, 'registered')
  await orm
    .update(decks)
    .set({ hidden_at: 1, hidden_by: 'operator', hidden_reason: 'test' })
    .where(deck)
  expect(await seen()).toEqual({ slide: { kind: 'hidden' }, place: false })
  // Another author registers the same address, and is suspended as well.
  await orm.update(decks).set({ deleted_at: 1 }).where(deck)
  await orm
    .update(externalSlides)
    .set({ released_at: 1, published_at: null })
    .where(eq(externalSlides.deck_id, 'registered'))
  await seedDeck(db, 'again', '55')
  await orm.insert(externalSlides).values({
    deck_id: 'again',
    source_url: url,
    normalized_url: url,
    title: 'Elsewhere',
    published_at: 1,
  })
  expect((await seen()).slide.kind).toBe('readable')
  await orm.insert(suspensions).values({
    user_id: '55',
    reason: 'test',
    suspended_at: 1,
    suspended_by: 'operator',
  })
  expect((await seen()).slide).toEqual({ kind: 'hidden' })
})
