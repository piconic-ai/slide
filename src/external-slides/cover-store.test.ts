import { drizzle } from 'drizzle-orm/d1'
import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import { externalSlides } from '../db/schema'
import { saveDeckMetadata } from '../decks/metadata-store'
import { applyMigrations } from '../db/test-migrations'
import { OWNER_ID, resetTables, seedDeck } from '../publication/test-support'
import { saveRegisteredPageText, saveSlideCover } from './cover-store'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const orm = drizzle(db)
beforeAll(() => applyMigrations(db))
beforeEach(async () => {
  await resetTables(db)
  await orm.run(sql`DELETE FROM external_slides`)
})
afterAll(() => platform.dispose())

const SOURCE = 'https://example.org/talk'

/** A slide as registration leaves it: the address is its title. */
async function registered(published = false) {
  await seedDeck(db, 'ext')
  await orm.insert(externalSlides).values({
    deck_id: 'ext',
    source_url: SOURCE,
    normalized_url: 'example.org/talk',
    title: 'example.org/talk',
    original_title: 'example.org/talk',
    published_at: published ? 5 : null,
  })
}

const row = () =>
  orm
    .select({
      title: externalSlides.title,
      originalTitle: externalSlides.original_title,
      description: externalSlides.original_description,
    })
    .from(externalSlides)
    .where(eq(externalSlides.deck_id, 'ext'))
    .get()

test('F47-AC39: Given a registered slide, When what its page says is saved, Then readers see the page’s title and description', async () => {
  await registered()
  await saveRegisteredPageText(db, 'ext', {
    title: 'Talk',
    description: 'About',
  })
  expect(await row()).toEqual({
    title: 'Talk',
    originalTitle: 'Talk',
    description: 'About',
  })
})

test('F47-AC41: Given a page without a title, When what it says is saved, Then the address stays the title', async () => {
  await registered()
  await saveRegisteredPageText(db, 'ext', {
    title: null,
    description: 'About',
  })
  expect(await row()).toEqual({
    title: 'example.org/talk',
    originalTitle: 'example.org/talk',
    description: 'About',
  })
})

test('F47-AC40: Given a published slide, When its cover is refreshed with the page, Then an unsaved title follows the page and a saved one stays', async () => {
  await registered(true)
  await saveSlideCover(db, 'ext', SOURCE, null, 10, null, {
    title: 'Talk',
    description: 'About',
  })
  expect((await row())?.title).toBe('Talk')

  await saveDeckMetadata(db, 'ext', OWNER_ID, { title: 'Mine' })
  const { expires } = (await orm
    .select({ expires: externalSlides.cover_expires_at })
    .from(externalSlides)
    .get())!
  await saveSlideCover(db, 'ext', SOURCE, null, 20, expires, {
    title: 'Talk, revised',
    description: null,
  })
  expect(await row()).toEqual({
    title: 'Mine',
    originalTitle: 'Talk, revised',
    description: null,
  })
})

test('Given a cover refresh that could not read the page, When it is saved, Then what the page said before stays', async () => {
  await registered(true)
  await saveRegisteredPageText(db, 'ext', { title: 'Talk', description: 'A' })
  await saveSlideCover(db, 'ext', SOURCE, null, 10, null, null)
  expect(await row()).toEqual({
    title: 'Talk',
    originalTitle: 'Talk',
    description: 'A',
  })
})
