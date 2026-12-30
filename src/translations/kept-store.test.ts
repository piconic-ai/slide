import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { deckTranslations, pageTranslations } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { seedPublic } from '../publication/test-support'
import type { Lang } from '../site/i18n'
import { getPlatformProxy } from '../test-platform'
import { saveLinkedTranslation } from './deck-link-store'
import { readKeptTranslations } from './kept-store'
import { pageKeyOf } from './page-key'
import type { StoredTranslation } from './store'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const keyOf = (sentence: string, target: Lang = 'en', version = 'v1') =>
  pageKeyOf({ sentences: [sentence], target, version })

async function keep(
  deckId: string,
  sentence: string,
  translation: StoredTranslation,
  target: Lang = 'en',
  version = 'v1',
) {
  const key = await keyOf(sentence, target, version)
  await saveLinkedTranslation(db, { deckId, key, translation, now: 1 })
  return key.pageHash
}
const said = (text: string) => ({ kind: 'translated', texts: [text] }) as const

beforeAll(async () => {
  await applyMigrations(db)
  for (const id of ['mine', 'other', 'none']) await seedPublic(db, id, 1, id)
})
afterAll(() => platform.dispose())

test('F50-AC285: Given translations kept for two decks, in both languages and by two versions, When those of one are read, Then all of its own come by the hash of their sentences, also that there is none to make, and a row that cannot be read is left out', async () => {
  const start = await keep('mine', '開始', said('Start'))
  const end = await keep('mine', '終了', said('End'))
  const code = await keep('mine', 'コード', { kind: 'untranslatable' })
  await keep('mine', 'Start', said('開始'), 'ja')
  await keep('mine', '開始', said('Begin'), 'en', 'v2')
  await keep('other', '別', said('Another'))
  const broken = await keyOf('壊れた行')
  const columns = {
    page_hash: broken.pageHash,
    source_lang: broken.sourceLang,
    target_lang: broken.targetLang,
    version: broken.version,
  }
  const orm = drizzle(db)
  await orm
    .insert(pageTranslations)
    .values({ ...columns, outcome: 'translated', texts: '{', created_at: 1 })
  await orm.insert(deckTranslations).values({ ...columns, deck_id: 'mine' })

  const kept = await readKeptTranslations(db, {
    deckId: 'mine',
    target: 'en',
    version: 'v1',
  })
  expect(Object.fromEntries(kept)).toEqual({
    [start]: said('Start'),
    [end]: said('End'),
    [code]: { kind: 'untranslatable' },
  })
  expect(
    await readKeptTranslations(db, {
      deckId: 'none',
      target: 'en',
      version: 'v1',
    }),
  ).toEqual(new Map())
})
