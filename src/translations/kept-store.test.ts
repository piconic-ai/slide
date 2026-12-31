import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { deckTranslations, pageTranslations } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { seedPublic } from '../publication/test-support'
import type { Lang } from '../site/i18n'
import { getPlatformProxy } from '../test-platform'
import { saveLinkedTranslation, type SeenAs } from './deck-link-store'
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
  seen?: SeenAs,
) {
  const key = await keyOf(sentence, target, version)
  await saveLinkedTranslation(db, { deckId, key, translation, now: 1, seen })
  return key.pageHash
}
/** The version of each deck that is public. */
const versions = new Map<string, string>()
const said = (text: string) => ({ kind: 'translated', texts: [text] }) as const

beforeAll(async () => {
  await applyMigrations(db)
  for (const id of ['mine', 'other', 'none', 'slides', 'steps'])
    versions.set(id, await seedPublic(db, id, 1, id))
})
afterAll(() => platform.dispose())

const read = (deckId: string, hashes: readonly string[]) =>
  readKeptTranslations(db, {
    deckId,
    deploymentId: versions.get(deckId) ?? '-',
    hashes,
    pages: [2, 4],
    target: 'en',
    version: 'v1',
  })

test('F50-AC285: Given translations kept for two decks, in both languages and by two versions, When some of one are read by the hash of what they translate, Then its own come, also that there is none to make, and a row that cannot be read is left out', async () => {
  const start = await keep('mine', '開始', said('Start'))
  const code = await keep('mine', 'コード', { kind: 'untranslatable' })
  const unasked = await keep('mine', '終了', said('End'))
  await keep('mine', 'Start', said('開始'), 'ja')
  await keep('mine', '開始', said('Begin'), 'en', 'v2')
  const others = await keep('other', '別', said('Another'))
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

  const asked = [start, code, others, broken.pageHash]
  const kept = await read('mine', asked)
  expect(Object.fromEntries(kept.texts)).toEqual({
    [start]: said('Start'),
    [code]: { kind: 'untranslatable' },
  })
  expect(kept.texts.has(unasked)).toBe(false)
  expect(kept.slides).toEqual(new Map())
  expect(await read('none', asked)).toEqual({
    texts: new Map(),
    slides: new Map(),
    opened: [],
  })
})

test('F50-AC288: Given pages of the slides asked for in the version now public, words asked for as none of them, and slides that are then replaced, When the deck is read from a page on, Then that page and the two after it are there to go along, and nothing once they are replaced', async () => {
  const deploymentId = versions.get('slides')!
  const seen = (sentence: string, page?: number) =>
    keep(
      'slides',
      sentence,
      said(sentence),
      'en',
      'v1',
      page ? { deploymentId, pages: [page] } : undefined,
    )
  await seen('一', 1)
  const second = await seen('二', 2)
  const fourth = await seen('四', 4)
  await seen('五', 5)
  // The same words on the last page as on the first of these.
  await seen('二', 5)
  const title = await seen('題名')
  const { texts, slides, opened } = await read('slides', [title])
  expect(opened).toEqual([second])
  expect(Object.fromEntries(slides)).toEqual({
    [second]: said('二'),
    [fourth]: said('四'),
  })
  expect(Object.fromEntries(texts)).toEqual({ [title]: said('題名') })
  versions.set('slides', 'another')
  expect((await read('slides', [title])).slides).toEqual(new Map())
})

test('F50-AC288: Given pages that say other words at each step, and the last page asked for first, When the deck is read, Then the pages come in their order, and the words of one page as they were first asked for', async () => {
  const deploymentId = versions.get('steps')!
  for (const [page, sentence] of [
    [4, '四'],
    [2, 'に'],
    [2, 'に、そして'],
    [2, 'に、そして、さらに'],
    [2, 'に、そして、さらに、終わり'],
  ] as const)
    await keep('steps', sentence, said(sentence), 'en', 'v1', {
      deploymentId,
      pages: [page],
    })
  const { slides, opened } = await read('steps', [])
  expect(opened).toEqual([...slides.keys()].slice(0, 4))
  expect([...slides.values()]).toEqual([
    said('に'),
    said('に、そして'),
    said('に、そして、さらに'),
    said('に、そして、さらに、終わり'),
    said('四'),
  ])
})
