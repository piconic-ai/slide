import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import { translatedImageShotKey } from '../covers/translated-image-shot'
import {
  decks,
  translatedShots,
  translatedWords,
  translationOptOuts,
} from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { seedDeployment, seedPublic } from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'
import { saveLinkedTranslation } from '../translations/deck-link-store'
import { pageKeyOf } from '../translations/page-key'
import { TRANSLATION_VERSION } from '../translations/prompt'
import { normalizeSentence } from '../translations/sentences'
import type { StoredTranslation } from '../translations/store'
import { readKeptSlides } from './kept-list-store'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const limits = {
  uncheckedSentencesAccepted: true,
  monthlyBudgetUnits: 100,
  authorMonthlyBudgetUnits: 10,
  unitsPerMillionChars: 100,
  authorWindowSeconds: 60,
  authorPagesPerWindow: 10,
  maxSentences: 10,
  maxSentenceChars: 100,
  maxTotalChars: 1000,
}

function countedEnv(covers = '') {
  const prepare = vi.fn((query: string) => db.prepare(query))
  const batch = vi.fn((statements: D1PreparedStatement[]) =>
    db.batch(statements),
  )
  const DB = new Proxy(db, {
    get: (target, key) =>
      key === 'prepare'
        ? prepare
        : key === 'batch'
          ? batch
          : Reflect.get(target, key),
  })
  const env = {
    ...platform.env,
    DB,
    TRANSLATION_LIMITS: limits,
    TRANSLATED_COVER_SHOTS: covers as Env['TRANSLATED_COVER_SHOTS'],
  }
  return { env, prepare, batch }
}

const slide = (id: string, title: string) => ({
  title,
  cover: { kind: 'deployment', id } as const,
})
const said = (text: string) => ({ kind: 'translated', texts: [text] }) as const

async function published(
  deckId: string,
  title: string,
  translation: StoredTranslation | null,
  version: string = TRANSLATION_VERSION,
) {
  const id = await seedPublic(db, deckId, 1, title, deckId)
  if (translation) {
    const key = await pageKeyOf({
      sentences: [normalizeSentence(title)],
      target: 'en',
      version,
    })
    await saveLinkedTranslation(db, { deckId, key, translation, now: 1 })
  }
  return slide(id, title)
}

beforeAll(async () => {
  await applyMigrations(db)
})
afterAll(() => platform.dispose())

test('F53-AC18: Given a mixed list with a repeated slide, When kept titles are read, Then one round trip returns only the changed title linked to an eligible public version', async () => {
  const first = await published('first', '  開始  ', said('Start'))
  const slides = [
    first,
    await published('none', '翻訳不可', { kind: 'untranslatable' }),
    await published('same', '東京', said('東京')),
    await published('other', first.title, null),
    await published('old', '旧訳', said('Old translation'), 'previous'),
    await published('stopped', '停止', said('Stopped')),
    await published('hidden', '非表示', said('Hidden')),
    await published('replaced', '差し替え', said('Replaced')),
    first,
  ]
  const replacement = await seedDeployment(db, 'replaced')
  const orm = drizzle(db)
  await orm.batch([
    orm
      .insert(translationOptOuts)
      .values({ user_id: 'stopped', created_at: 2 }),
    orm
      .update(decks)
      .set({ hidden_at: 2, hidden_by: 'operator', hidden_reason: 'test' })
      .where(eq(decks.id, 'hidden')),
    orm
      .update(decks)
      .set({ public_deployment_id: replacement })
      .where(eq(decks.id, 'replaced')),
  ])

  const { env, batch } = countedEnv()
  const kept = await readKeptSlides(env, slides, 'en')
  expect(kept.titles).toEqual(new Map([[first.cover.id, 'Start']]))
  expect(batch).toHaveBeenCalledTimes(1)
})

test('F53-AC18: Given slides without a title, one of whose pages says the words of their address, and slides with a title that is the same as theirs, When kept titles are read, Then only a title has its translation', async () => {
  const said = { kind: 'translated', texts: ['こんにちは'] } as const
  const asked = []
  for (const [deckId, title] of [
    ['hello', null],
    ['hi', 'hi'],
  ] as const) {
    const id = await seedPublic(db, deckId, 1, title)
    const key = await pageKeyOf({
      sentences: [deckId],
      target: 'ja',
      version: TRANSLATION_VERSION,
    })
    await saveLinkedTranslation(db, { deckId, key, translation: said, now: 1 })
    asked.push(slide(id, deckId))
  }
  const { env } = countedEnv()
  expect((await readKeptSlides(env, asked, 'ja')).titles).toEqual(
    new Map([[asked[1]!.cover.id, 'こんにちは']]),
  )
})

test('F53-AC18: Given a list that begins with slides that have nothing to give, and then more kept titles than go along, When kept titles are read, Then the first 200 that are kept come', async () => {
  const asked = [
    await published('untitled', 'untitled', null),
    await published('unknown', '未訳', null),
    await published('code', '翻訳できない', { kind: 'untranslatable' }),
  ]
  for (let n = 1; n <= 202; n++)
    asked.push(await published(`many-${n}`, `題名 ${n}`, said(`Title ${n}`)))
  const { env } = countedEnv()
  const kept = await readKeptSlides(env, asked, 'en')
  expect([...kept.titles.values()]).toEqual(
    Array.from({ length: 200 }, (_, n) => `Title ${n + 1}`),
  )
}, 60_000)

test('F53-AC18, F50-AC300: Given translation is off, When kept titles and covers are read, Then no query is made', async () => {
  const { env, prepare } = countedEnv('on')
  const kept = await readKeptSlides(
    { ...env, TRANSLATION_LIMITS: undefined },
    [slide('one', '開始')],
    'en',
  )
  expect(kept.titles.size + kept.covers.size).toBe(0)
  expect(prepare).not.toHaveBeenCalled()
})

test.each([
  {
    given: "only titles in the reader's language",
    slides: [slide('one', 'Start'), slide('two', 'End')],
  },
  {
    given: 'only external or missing covers',
    slides: [
      { title: '開始', cover: { kind: 'external-talk' as const, id: 1 } },
      { title: '終了', cover: null },
    ],
  },
  { given: 'an empty list', slides: [] },
])(
  'F53-AC18: Given $given, When kept titles are read, Then no query is made',
  async ({ slides }) => {
    const { env, prepare } = countedEnv()
    const kept = await readKeptSlides(env, slides, 'en')
    expect(kept.titles.size).toBe(0)
    expect(prepare).not.toHaveBeenCalled()
  },
)

test('F53-AC18: Given a database that does not answer, When kept titles are read, Then there are none, and the list goes on', async () => {
  const DB = {
    prepare: () => {
      throw new Error('D1 is away')
    },
  } as unknown as D1Database
  const kept = await readKeptSlides(
    { ...platform.env, DB, TRANSLATION_LIMITS: limits },
    [slide('one', '開始')],
    'en',
  )
  expect(kept.titles.size).toBe(0)
})

test('F50-AC300: Given covers of which one is kept in the language of the reader as it would be taken today, When a list is read, Then one round trip tells of that cover, with the titles', async () => {
  const slides = []
  for (const variant of ['kept', 'outdated', 'Japanese', 'needless']) {
    const item = await published(`cover-${variant}`, '表紙', said('Cover'))
    slides.push(item)
    const { id } = item.cover
    const target = { kind: 'cover', deploymentId: id } as const
    const { tag } = await translatedImageShotKey(target, 'en')
    const taken = variant !== 'needless'
    await drizzle(db)
      .insert(translatedShots)
      .values({
        deployment_id: id,
        page: 0,
        language: variant === 'Japanese' ? 'ja' : 'en',
        tag: variant === 'outdated' ? 'earlier' : tag,
        outcome: taken ? 'shot' : 'same-language',
        object_key: taken ? `translated-shots/${id}` : null,
        deck_id: `cover-${variant}`,
        kept_at: 1,
      })
  }
  const { env, batch } = countedEnv('on')
  const kept = await readKeptSlides(env, slides, 'en')
  expect(kept.language).toBe('en')
  expect(kept.covers).toEqual(new Set([slides[0]!.cover.id]))
  expect(kept.titles.size).toBe(slides.length)
  expect(batch).toHaveBeenCalledTimes(1)
})

test('F50-AC300: Given slides with a title in English, When a list of them is read in English, Then their covers are asked for, which may say something else, and none where they are not taken', async () => {
  const slides = [slide('one', 'Start')]
  const off = countedEnv('')
  await readKeptSlides(off.env, slides, 'en')
  expect(off.prepare).not.toHaveBeenCalled()
  const on = countedEnv('on')
  const kept = await readKeptSlides(on.env, slides, 'en')
  expect(kept.covers.size).toBe(0)
  expect(on.batch).toHaveBeenCalledTimes(1)
})

test('F50-AC300, F50-AC295: Given slides with Japanese in their title, When a list of them is read in Japanese, Then no query is made', async () => {
  const { env, prepare } = countedEnv('on')
  const slides = [slide('one', '開始'), slide('two', 'Hono のはなし')]
  await readKeptSlides(env, slides, 'ja')
  expect(prepare).not.toHaveBeenCalled()
})

test('F50-AC313: Given slides with events, When a list of them is read in English, Then the names that are written come in the same round trip, and the others are left for the pages that ask for them', async () => {
  const kept = (words: string, translated: string | null, target = 'en') => ({
    words,
    kind: 'name' as const,
    target_lang: target,
    translated,
    version: 'names',
    asked_at: 1,
  })
  await drizzle(db)
    .insert(translatedWords)
    .values([
      kept('しもきたナイト', 'Shimokita Night'),
      kept('未定の会', null),
      kept('別の会', 'ベツノカイ', 'ja'),
    ])
  const first = await published('presented', '発表', said('Talk'))
  const at = (event: string | null) => ({ ...first, event })
  const { env, batch } = countedEnv('on')
  const slides = ['しもきたナイト', '未定の会', '別の会', 'Night', '', null]
  const read = await readKeptSlides(env, slides.map(at), 'en')
  expect(read.events).toEqual(new Map([['しもきたナイト', 'Shimokita Night']]))
  expect(read.titles.size).toBe(1)
  expect(batch).toHaveBeenCalledTimes(1)
})

test.each([
  ['in Japanese', 'ja', 'on'],
  ['where covers are not taken, which a page could not turn back', 'en', ''],
] as const)(
  'F50-AC313: Given a slide with an event, When a list is read %s, Then its name is not asked for',
  async (_, language, covers) => {
    const { env, prepare } = countedEnv(covers)
    const slides = [{ ...slide('one', '123'), event: 'しもきたナイト' }]
    const read = await readKeptSlides(env, slides, language)
    expect(read.events.size).toBe(0)
    if (language === 'en') expect(prepare).not.toHaveBeenCalled()
  },
)
