import { drizzle } from 'drizzle-orm/d1'
import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import { deployments, externalSlides } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  OWNER_ID,
  resetTables,
  seedDeck,
  seedDeployment,
} from '../publication/test-support'
import {
  readDeckMetadata,
  revertDeckMetadata,
  saveDeckMetadata,
} from './metadata-store'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const orm = drizzle(db)
beforeAll(() => applyMigrations(db))
beforeEach(async () => {
  await resetTables(db)
  await orm.run(sql`DELETE FROM external_slides`)
})
afterAll(() => platform.dispose())

/** A ready version whose HTML said these, the way finalization writes them. */
async function version(deck: string, title: string, description: string) {
  const id = await seedDeployment(db, deck)
  await orm
    .update(deployments)
    .set({
      title,
      description,
      original_title: title,
      original_description: description,
    })
    .where(eq(deployments.id, id))
  return id
}

const shown = (id: string) =>
  orm
    .select({ title: deployments.title, description: deployments.description })
    .from(deployments)
    .where(eq(deployments.id, id))
    .get()

test('F47-AC36, F47-AC38: Given two versions and a saved title, When the title goes back to the source, Then each version shows its own HTML title again and the description never moved', async () => {
  await seedDeck(db, 'talk')
  const first = await version('talk', 'First', 'About one')
  const second = await version('talk', 'Second', 'About two')

  expect(await saveDeckMetadata(db, 'talk', OWNER_ID, { title: 'Mine' })).toBe(
    true,
  )
  expect(await shown(first)).toEqual({
    title: 'Mine',
    description: 'About one',
  })
  expect(await shown(second)).toEqual({
    title: 'Mine',
    description: 'About two',
  })

  expect(await revertDeckMetadata(db, 'talk', OWNER_ID, 'title')).toBe(true)
  expect(await shown(first)).toEqual({
    title: 'First',
    description: 'About one',
  })
  expect(await shown(second)).toEqual({
    title: 'Second',
    description: 'About two',
  })
})

test('F47-AC36, F47-AC38: Given a saved title, When a new version is finalized and then the title goes back, Then the new version first keeps the author’s title and then follows its HTML', async () => {
  await seedDeck(db, 'talk')
  await version('talk', 'First', 'About one')
  await saveDeckMetadata(db, 'talk', OWNER_ID, { title: 'Mine' })

  const next = await version('talk', 'Next', 'About next')
  expect(await shown(next)).toEqual({
    title: 'Mine',
    description: 'About next',
  })

  await revertDeckMetadata(db, 'talk', OWNER_ID, 'title')
  expect(await shown(next)).toEqual({
    title: 'Next',
    description: 'About next',
  })
})

test('F47-AC38: Given an emptied description, When it goes back to the source, Then readers see the HTML description again and the title stays', async () => {
  await seedDeck(db, 'talk')
  const id = await version('talk', 'First', 'About one')
  await saveDeckMetadata(db, 'talk', OWNER_ID, {
    title: 'Mine',
    description: '',
  })
  expect(await shown(id)).toEqual({ title: 'Mine', description: null })

  await revertDeckMetadata(db, 'talk', OWNER_ID, 'description')
  expect(await shown(id)).toEqual({ title: 'Mine', description: 'About one' })
})

test('F47-AC38: Given versions with and without an HTML title and a saved title, When the title goes back, Then the untitled version has no title again and the other shows its own', async () => {
  await seedDeck(db, 'talk')
  const titled = await version('talk', 'First', 'About one')
  const untitled = await seedDeployment(db, 'talk')
  await saveDeckMetadata(db, 'talk', OWNER_ID, { title: 'Mine' })
  expect((await shown(untitled))?.title).toBe('Mine')

  await revertDeckMetadata(db, 'talk', OWNER_ID, 'title')
  expect((await shown(untitled))?.title).toBeNull()
  expect((await shown(titled))?.title).toBe('First')
})

test('F47-AC37: Given a saved title, When the editor reads the metadata, Then it gets the author’s values and what the named version’s HTML says', async () => {
  await seedDeck(db, 'talk')
  const first = await version('talk', 'First', 'About one')
  await version('talk', 'Second', 'About two')
  await saveDeckMetadata(db, 'talk', OWNER_ID, { title: 'Mine' })

  expect(await readDeckMetadata(db, 'talk', first)).toEqual({
    manual_title: 'Mine',
    manual_description: null,
    source: null,
    title: 'Mine',
    original_title: 'First',
    original_description: 'About one',
  })
})

test('Given someone else’s deck, When they revert a field, Then nothing changes', async () => {
  await seedDeck(db, 'talk')
  const id = await version('talk', 'First', 'About one')
  await saveDeckMetadata(db, 'talk', OWNER_ID, { title: 'Mine' })

  expect(await revertDeckMetadata(db, 'talk', 'someone', 'title')).toBe(false)
  expect((await shown(id))?.title).toBe('Mine')
})

async function external(deck: string, title: string) {
  await seedDeck(db, deck)
  await orm.insert(externalSlides).values({
    deck_id: deck,
    source_url: `https://example.org/${deck}`,
    normalized_url: `example.org/${deck}`,
    title,
    original_title: title,
  })
}

const externalTitle = async (deck: string) =>
  (
    await orm
      .select({ title: externalSlides.title })
      .from(externalSlides)
      .where(eq(externalSlides.deck_id, deck))
      .get()
  )?.title

test('F47-AC38: Given an external slide with a saved title, When the title goes back, Then readers see what the page said', async () => {
  await external('ext', 'From the page')
  await saveDeckMetadata(db, 'ext', OWNER_ID, { title: 'Mine' })
  expect(await externalTitle('ext')).toBe('Mine')

  await revertDeckMetadata(db, 'ext', OWNER_ID, 'title')
  expect(await externalTitle('ext')).toBe('From the page')
})

test('Given an external slide, When the page is read again, Then an unsaved title follows the page and a saved one stays', async () => {
  await external('ext', 'example.org/ext')
  await orm
    .update(externalSlides)
    .set({ original_title: 'Talk' })
    .where(eq(externalSlides.deck_id, 'ext'))
  expect(await externalTitle('ext')).toBe('Talk')

  await saveDeckMetadata(db, 'ext', OWNER_ID, { title: 'Mine' })
  await orm
    .update(externalSlides)
    .set({ original_title: 'Talk, revised' })
    .where(eq(externalSlides.deck_id, 'ext'))
  expect(await externalTitle('ext')).toBe('Mine')

  expect(await readDeckMetadata(db, 'ext', null)).toMatchObject({
    original_title: 'Talk, revised',
    source: 'https://example.org/ext',
  })
})
