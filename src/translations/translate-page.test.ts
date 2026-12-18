// The model is a stand-in. This suite shows that stored translations are reused through D1; it does not show that Workers AI works.
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import { applyMigrations } from '../db/test-migrations'
import { seedPublic } from '../publication/test-support'
import { findLinkedTranslation, saveLinkedTranslation } from './deck-link-store'
import { modelLines, readModelInput } from './test-model'
import { translatePage, type TranslationPorts } from './translate-page'

const platform = await getPlatformProxy<Env>({ persist: false })
const database = platform.env.DB
const page = {
  sentences: ['こんにちは', '世界'],
  target: 'en',
  version: 'v1',
} as const
const translated = { kind: 'translated', texts: ['EN: こんにちは', 'EN: 世界'] }

const deckId = 'talk'
beforeAll(async () => {
  await applyMigrations(database)
  await seedPublic(database, deckId, 1, 'Talk')
})
beforeEach(async () => {
  await database.prepare('DELETE FROM deck_translations').run()
  await database.prepare('DELETE FROM page_translations').run()
})
afterAll(() => platform.dispose())

const ports = (ask: TranslationPorts['ask']): TranslationPorts => ({
  find: (key) => findLinkedTranslation(database, deckId, key),
  reserve: async () => true,
  save: (key, translation) =>
    saveLinkedTranslation(database, { deckId, key, translation, now: 1 }),
  ask,
})

function fakeModel() {
  return vi.fn<TranslationPorts['ask']>(async (messages) => {
    const { pages } = readModelInput(messages)
    return modelLines(pages, 'ja', (text) => 'EN: ' + text)
  })
}

function storedRows() {
  return database
    .prepare('SELECT COUNT(*) AS total FROM page_translations')
    .first<number>('total')
}

test('F50-AC11: Given a page translated once, When the same sentences are asked for again, Then the stored texts come back and the model was asked once', async () => {
  const ask = fakeModel()
  expect(await translatePage(ports(ask), page)).toEqual(translated)
  expect(await translatePage(ports(ask), page)).toEqual(translated)
  expect(ask).toHaveBeenCalledTimes(1)
})

test('F50-AC11: Given two requests that name no slide or version, When their sentences, target and version are the same, Then one stored row answers both', async () => {
  const first = fakeModel()
  const second = fakeModel()
  expect(await translatePage(ports(first), page)).toEqual(translated)
  expect(
    await translatePage(ports(second), {
      ...page,
      sentences: [...page.sentences],
    }),
  ).toEqual(translated)
  expect(first).toHaveBeenCalledTimes(1)
  expect(second).not.toHaveBeenCalled()
  expect(await storedRows()).toBe(1)
})

test('F50-AC12: Given a page translated once, When one sentence has changed, Then the model is asked again and the old texts are not returned', async () => {
  const ask = fakeModel()
  expect(await translatePage(ports(ask), page)).toEqual(translated)
  const changed = { ...page, sentences: ['こんにちは', '日本'] }
  expect(await translatePage(ports(ask), changed)).toEqual({
    kind: 'translated',
    texts: ['EN: こんにちは', 'EN: 日本'],
  })
  expect(ask).toHaveBeenCalledTimes(2)
})

test('F50-AC13: Given a page translated under one version, When asked for under another version, Then the model is asked again and both rows are kept', async () => {
  const ask = fakeModel()
  expect(await translatePage(ports(ask), page)).toEqual(translated)
  expect(await translatePage(ports(ask), { ...page, version: 'v2' })).toEqual(
    translated,
  )
  expect(ask).toHaveBeenCalledTimes(2)
  expect(await storedRows()).toBe(2)
})

test('F50-AC18: Given a model that rejects, When translated, Then the page stays untranslated and no row is stored', async () => {
  const ask = fakeModel().mockRejectedValue(new Error('Model unavailable'))
  expect(await translatePage(ports(ask), page)).toEqual({
    kind: 'untranslated',
    reason: 'failed',
  })
  expect(ask).toHaveBeenCalledTimes(1)
  expect(await storedRows()).toBe(0)
})
