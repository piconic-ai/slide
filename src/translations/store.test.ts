import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import { applyMigrations } from '../db/test-migrations'
import { pageKeyOf } from './page-key'
import { findPageTranslation, savePageTranslation } from './store'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const page = {
  sentences: ['開始', '終了'],
  target: 'en',
  version: 'v1',
} as const
const key = await pageKeyOf(page)
const translation = { kind: 'translated', texts: ['Start', 'Finish'] } as const
const input = { key, translation, now: 10 }

beforeAll(() => applyMigrations(db))
beforeEach(async () => {
  await db.prepare('DELETE FROM page_translations').run()
})
afterAll(() => platform.dispose())

test('F50-AC11: Given a saved translation, When found by a key made from the same sentences, target and version, Then its texts come back in order', async () => {
  await savePageTranslation(db, input)
  expect(await findPageTranslation(db, await pageKeyOf(page))).toStrictEqual(
    translation,
  )
})

test('F50-AC11: Given a page saved as untranslatable, When found, Then it comes back as untranslatable', async () => {
  await savePageTranslation(db, {
    ...input,
    translation: { kind: 'untranslatable' },
  })
  expect(await findPageTranslation(db, key)).toStrictEqual({
    kind: 'untranslatable',
  })
})

test('F50-AC12: Given a saved translation, When found by a key whose sentences differ in one sentence, Then nothing is found', async () => {
  await savePageTranslation(db, input)
  const changed = await pageKeyOf({ ...page, sentences: ['開始', '休憩'] })
  expect(await findPageTranslation(db, changed)).toBeNull()
})

test('F50-AC13: Given a saved translation, When found by a key of another version, Then nothing is found', async () => {
  await savePageTranslation(db, input)
  const changed = await pageKeyOf({ ...page, version: 'v2' })
  expect(await findPageTranslation(db, changed)).toBeNull()
})

test('Given a saved translation, When found by a key of the other target language, Then nothing is found', async () => {
  await savePageTranslation(db, input)
  const changed = await pageKeyOf({ ...page, target: 'ja' })
  expect(await findPageTranslation(db, changed)).toBeNull()
})

test('Given a saved translation, When found by a key that differs only in the target language, Then nothing is found', async () => {
  await savePageTranslation(db, input)
  expect(await findPageTranslation(db, { ...key, targetLang: 'ja' })).toBeNull()
})

test('Given a saved translation, When found by a key that differs only in the source language, Then nothing is found', async () => {
  await savePageTranslation(db, input)
  expect(await findPageTranslation(db, { ...key, sourceLang: 'en' })).toBeNull()
})

test.each([[[]], [['']]])(
  'Given a translation that holds no usable text, When saved, Then it is refused and nothing is stored (%j)',
  async (texts) => {
    await expect(
      savePageTranslation(db, {
        ...input,
        translation: { kind: 'translated', texts },
      }),
    ).rejects.toThrow('at least one non-empty text')
    expect(await findPageTranslation(db, key)).toBeNull()
  },
)

test('Given a saved translation, When the same key is saved again with other texts, Then the first texts stay', async () => {
  await savePageTranslation(db, input)
  await savePageTranslation(db, {
    key,
    translation: { kind: 'translated', texts: ['Begin', 'End'] },
    now: 20,
  })
  expect(await findPageTranslation(db, key)).toStrictEqual(translation)
})

test.each(['not json', '[]', '[1]', '[""]'])(
  'Given a row whose texts are not a JSON list of sentences, When found, Then nothing is found (%s)',
  async (texts) => {
    await db
      .prepare(`
    INSERT INTO page_translations (page_hash, source_lang, target_lang, version, outcome, texts, created_at)
    VALUES (?, ?, ?, ?, 'translated', ?, ?)
  `)
      .bind(
        key.pageHash,
        key.sourceLang,
        key.targetLang,
        key.version,
        texts,
        input.now,
      )
      .run()
    expect(await findPageTranslation(db, key)).toBeNull()
  },
)
