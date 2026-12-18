import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import {
  decks,
  deckTranslations,
  deployments,
  pageTranslations,
  suspensions,
} from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { getPlatformProxy } from '../test-platform'
import {
  findLinkedTranslation,
  releaseDeckTranslations,
  saveLinkedTranslation,
} from './deck-link-store'
import { pageKeyOf } from './page-key'
import { findPageTranslation, savePageTranslation } from './store'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const orm = drizzle(db)
const key = await pageKeyOf({
  sentences: ['開始'],
  target: 'en',
  version: 'v1',
})
const translation = { kind: 'translated', texts: ['Start'] } as const
const input = { deckId: 'a', key, translation, now: 10 }
const links = () =>
  orm.select().from(deckTranslations).orderBy(deckTranslations.deck_id)
const linkFor = (deck_id: string) => ({
  deck_id,
  page_hash: key.pageHash,
  source_lang: key.sourceLang,
  target_lang: key.targetLang,
  version: key.version,
})

beforeAll(async () => {
  await applyMigrations(db)
  for (const id of ['a', 'b']) {
    await orm
      .insert(decks)
      .values({ id, slug: id, owner_user_id: id, created_at: 1 })
    await orm.insert(deployments).values({
      id,
      deck_id: id,
      idempotency_key: id,
      inventory_digest: 'g',
      source: 'browser',
      state: 'ready',
      total_bytes: 1,
      token_hash: 'h',
      created_at: 1,
      expires_at: 2,
      credential_expires_at: 2,
      ready_at: 1,
    })
    await orm
      .update(decks)
      .set({ public_deployment_id: id })
      .where(eq(decks.id, id))
  }
})
beforeEach(async () => {
  await orm.batch([
    orm.delete(deckTranslations),
    orm.delete(pageTranslations),
    orm.delete(suspensions),
    orm
      .update(deployments)
      .set({ state: 'ready', ready_at: 1 })
      .where(eq(deployments.id, 'a')),
    orm
      .update(decks)
      .set({ public_deployment_id: 'a', hidden_at: null })
      .where(eq(decks.id, 'a')),
  ])
})
afterAll(() => platform.dispose())

test('F50-AC259: Given two visible decks, When one saves and the other reuses twice, Then each links the same single translation once', async () => {
  expect(await findLinkedTranslation(db, 'b', key)).toBeNull()
  await saveLinkedTranslation(db, input)
  expect(await links()).toEqual([linkFor('a')])
  expect(await findLinkedTranslation(db, 'b', key)).toEqual(translation)
  expect(await findLinkedTranslation(db, 'b', key)).toEqual(translation)
  expect(await links()).toEqual([linkFor('a'), linkFor('b')])
  expect(await orm.$count(pageTranslations)).toBe(1)
})

test('F50-AC260: Given two versions used by different decks, When one deck is released, Then only its version and link disappear', async () => {
  const second = { ...key, version: 'v2' }
  await saveLinkedTranslation(db, input)
  await saveLinkedTranslation(db, { ...input, deckId: 'b', key: second })
  await releaseDeckTranslations(db, ['a'])
  expect(await findPageTranslation(db, key)).toBeNull()
  expect(await findPageTranslation(db, second)).toEqual(translation)
  expect(await links()).toEqual([{ ...linkFor('b'), version: 'v2' }])
})

test('F50-AC262: Given conflicting saves for a shared key, When the decks are released in turn, Then the first answer survives until the last release', async () => {
  await saveLinkedTranslation(db, input)
  await saveLinkedTranslation(db, {
    ...input,
    deckId: 'b',
    translation: { kind: 'untranslatable' },
  })
  await releaseDeckTranslations(db, ['a'])
  expect(await findPageTranslation(db, key)).toEqual(translation)
  expect(await links()).toEqual([linkFor('b')])
  await releaseDeckTranslations(db, ['b'])
  expect(await findPageTranslation(db, key)).toBeNull()
  expect(await links()).toEqual([])
})

test('F50-AC260: Given an untranslatable page, When saved and released, Then its link and outcome disappear together', async () => {
  await saveLinkedTranslation(db, {
    ...input,
    translation: { kind: 'untranslatable' },
  })
  expect(await findPageTranslation(db, key)).toEqual({ kind: 'untranslatable' })
  expect(await links()).toEqual([linkFor('a')])
  await releaseDeckTranslations(db, ['a'])
  expect(await findPageTranslation(db, key)).toBeNull()
  expect(await links()).toEqual([])
})

const updateDeck = (changes: Partial<typeof decks.$inferInsert>) =>
  orm.update(decks).set(changes).where(eq(decks.id, 'a'))

test.each([
  ['unpublished', () => updateDeck({ public_deployment_id: null })],
  ['hidden', () => updateDeck({ hidden_at: 2 })],
  [
    'owned by a suspended author',
    () =>
      orm.insert(suspensions).values({
        user_id: 'a',
        suspended_at: 2,
        suspended_by: 'operator',
        reason: 'abuse',
      }),
  ],
  [
    'pointing to another deck’s deployment',
    () => updateDeck({ public_deployment_id: 'b' }),
  ],
  [
    'pointing to an unfinished deployment',
    () =>
      orm
        .update(deployments)
        .set({ state: 'uploading', ready_at: null })
        .where(eq(deployments.id, 'a')),
  ],
] as const)(
  'F50-AC263: Given a deck now %s, When a late save or reuse occurs, Then neither writes for it and the visible deck can still save both rows',
  async (_, stop) => {
    await stop()
    await saveLinkedTranslation(db, input)
    expect(await findPageTranslation(db, key)).toBeNull()
    expect(await links()).toEqual([])
    await saveLinkedTranslation(db, { ...input, deckId: 'b' })
    expect(await findLinkedTranslation(db, 'a', key)).toEqual(translation)
    expect(await links()).toEqual([linkFor('b')])
  },
)

test.each([[[]], [['']]])(
  'F50-AC259: Given unusable texts %j, When saving, Then validation refuses both writes',
  async (texts) => {
    await expect(
      saveLinkedTranslation(db, {
        ...input,
        translation: { kind: 'translated', texts },
      }),
    ).rejects.toThrow('at least one non-empty text')
    expect(await orm.$count(pageTranslations)).toBe(0)
    expect(await links()).toEqual([])
  },
)

test('F50-AC265: Given a legacy translation, When released repeatedly, Then it survives until reused and released', async () => {
  await savePageTranslation(db, input)
  await releaseDeckTranslations(db, ['a'])
  await releaseDeckTranslations(db, ['a'])
  expect(await findLinkedTranslation(db, 'a', key)).toEqual(translation)
  await releaseDeckTranslations(db, [])
  expect(await links()).toEqual([linkFor('a')])
  expect(await findPageTranslation(db, key)).toEqual(translation)
  await releaseDeckTranslations(db, ['a'])
  await releaseDeckTranslations(db, ['a'])
  expect(await findPageTranslation(db, key)).toBeNull()
  expect(await links()).toEqual([])
})

test('F50-AC265: Given a shared translation across chunks, When more than 100 IDs are released, Then all links and the last translation disappear', async () => {
  await saveLinkedTranslation(db, input)
  await findLinkedTranslation(db, 'b', key)
  const others = Array.from({ length: 100 }, (_, i) => String(i))
  await releaseDeckTranslations(db, ['a', ...others, 'b'])
  expect(await links()).toEqual([])
  expect(await findPageTranslation(db, key)).toBeNull()
})
