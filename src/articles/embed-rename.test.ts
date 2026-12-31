import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import { accounts, profiles } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { renameHandle } from '../handles/store'
import {
  INVITED_ID,
  OWNER_ID,
  resetTables,
  seedPublic,
} from '../publication/test-support'
import type { Handle } from '../share/handle'
import { resolveEmbeds } from './embed-store'
import { renderArticle } from './markdown'

const platform = await getPlatformProxy<Env>({ persist: false })
const database = platform.env.DB
const db = drizzle(database)
const contentBase = new URL('https://content.example')
const CAROL = 'u-carol'

let aliceVersion = ''

beforeAll(() => applyMigrations(database))
beforeEach(async () => {
  await resetTables(database)
  await db.insert(accounts).values([
    { user_id: OWNER_ID, handle: 'alice', created_at: 1 },
    { user_id: INVITED_ID, handle: 'bob', created_at: 1 },
    { user_id: CAROL, handle: 'carol', created_at: 1 },
  ])
  await db.insert(profiles).values([
    { user_id: OWNER_ID, name: 'Alice' },
    { user_id: INVITED_ID, name: 'Bob' },
  ])
  aliceVersion = await seedPublic(
    database,
    'a',
    10,
    'Alice talk',
    OWNER_ID,
    'talk',
  )
  await seedPublic(database, 'b', 20, 'Bob talk', INVITED_ID, 'bob-talk')
  await seedPublic(database, 'c', 30, 'Carol talk', CAROL, 'carol-talk')
})
afterAll(() => platform.dispose())

/** The pages an article wrote before any handle changed. */
const pages = [
  { handle: 'alice', slug: 'talk', page: 2 },
  { handle: 'bob', slug: 'bob-talk', page: 3 },
]

const rename = (id: string, to: string) =>
  renameHandle(database, {
    owner: { kind: 'person', id },
    to: to as Handle,
    now: 1000,
  })

test('F30-AC7: Given alice’s article embeds her own page and bob’s page, When an operator changes alice’s handle, Then the article shows the same pages', async () => {
  const embedsOf = (handle: string) =>
    resolveEmbeds(database, {
      pages,
      own: {
        audience: 'author',
        handle,
        slug: 'talk',
        previewVersion: { id: aliceVersion, coverPath: null },
      },
      contentBase,
    })
  const before = await embedsOf('alice')
  expect([...before.values()].map((embed) => embed.kind)).toEqual([
    'own',
    'other',
  ])
  expect(await rename(OWNER_ID, 'alice-new')).toBe('renamed')
  // The viewer reads the deck under its owner's handle now.
  expect(await embedsOf('alice-new')).toEqual(before)
})

test('F30-AC7, F50-AC320: Given carol’s article embeds alice’s and bob’s pages, When an operator changes both handles, Then the article shows the same pages with the same authors, and their titles are asked for under the new handles', async () => {
  const embeds = () =>
    resolveEmbeds(database, {
      pages,
      own: {
        audience: 'author',
        handle: 'carol',
        slug: 'carol-talk',
        previewVersion: null,
      },
      contentBase,
    })
  const origin = 'https://slide.example'
  const body = pages
    .map(({ handle, slug, page }) => `${origin}/@${handle}/${slug}/${page}`)
    .join('\n\n')
  const shown = (found: Awaited<ReturnType<typeof embeds>>) =>
    renderArticle(body, { origin, embeds: found, lang: 'en' })
  const before = await embeds()
  expect([...before.values()]).toMatchObject([
    { title: 'Alice talk', author: 'Alice', deck: { handle: 'alice' } },
    { title: 'Bob talk', author: 'Bob', deck: { handle: 'bob' } },
  ])
  expect(await rename(OWNER_ID, 'alice-new')).toBe('renamed')
  expect(await rename(INVITED_ID, 'bob-new')).toBe('renamed')
  const after = await embeds()
  expect(shown(after)).toBe(shown(before))
  expect(shown(after)).toContain('“Alice talk” by Alice, page 2')
  expect([...after.values()]).toMatchObject([
    { kind: 'other', deck: { handle: 'alice-new', slug: 'talk' } },
    { kind: 'other', deck: { handle: 'bob-new', slug: 'bob-talk' } },
  ])
})

test('F30-AC7: Given a changed handle that someone took again after the hold, When an article embeds a page under it, Then the new holder’s slides are looked up, not the moved person’s', async () => {
  expect(await rename(INVITED_ID, 'bob-new')).toBe('renamed')
  await db
    .insert(accounts)
    .values({ user_id: 'u-new-bob', handle: 'bob', created_at: 2 })
  const found = await resolveEmbeds(database, {
    pages,
    own: {
      audience: 'author',
      handle: 'carol',
      slug: 'carol-talk',
      previewVersion: null,
    },
    contentBase,
  })
  expect([...found.keys()]).toEqual(['alice/talk/2'])
})

test('F26-AC101, F26-AC102, F30-AC7: Given alice’s article with her pages under her old handle around forty of bob’s slides, When an operator changes her handle, Then her pages stay her own, uncounted, and all forty of bob’s still show', async () => {
  for (let index = 0; index < 40; index++)
    await seedPublic(
      database,
      `b${index}`,
      40 + index,
      `B ${index}`,
      INVITED_ID,
      `d${index}`,
    )
  const bobs = Array.from({ length: 40 }, (_, index) => ({
    handle: 'bob',
    slug: `d${index}`,
    page: 1,
  }))
  const hers = (from: number, count: number) =>
    Array.from({ length: count }, (_, index) => ({
      handle: 'alice',
      slug: 'talk',
      page: from + index,
    }))
  const written = [...hers(1, 1), ...bobs, ...hers(2, 44)]
  expect(await rename(OWNER_ID, 'alice-new')).toBe('renamed')
  const found = await resolveEmbeds(database, {
    pages: written,
    own: {
      audience: 'author',
      handle: 'alice-new',
      slug: 'talk',
      previewVersion: { id: aliceVersion, coverPath: null },
    },
    contentBase,
  })
  const kinds = [...found.values()].map((embed) => embed.kind)
  expect(kinds.filter((kind) => kind === 'own')).toHaveLength(45)
  expect(kinds.filter((kind) => kind === 'other')).toHaveLength(40)
}, 60_000)
