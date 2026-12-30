import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { DomUtils, parseDocument } from 'htmlparser2'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import server from '../app/routes'
import {
  deckTranslations,
  deployments,
  pageTranslations,
  slideTranslations,
} from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  OWNER_ID,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'
import { setTranslationAllowed } from '../translations/author-setting-store'
import { saveLinkedTranslation } from '../translations/deck-link-store'
import { pageHashOf, pageKeyOf } from '../translations/page-key'
import { TRANSLATION_VERSION } from '../translations/prompt'
import type { StoredTranslation } from '../translations/store'
import { openKept, parseKeptPages } from './kept-slides'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const orm = drizzle(db)
const env: Env = {
  ...testEnv(platform.env),
  TRANSLATION_LIMITS: {
    uncheckedSentencesAccepted: true,
    monthlyBudgetUnits: 1000,
    authorMonthlyBudgetUnits: 1000,
    unitsPerMillionChars: 100,
    authorWindowSeconds: 3600,
    authorPagesPerWindow: 100,
    maxSentences: 5,
    maxSentenceChars: 40,
    maxTotalChars: 80,
  },
}
const title = '星空の <b>観察</b> & 記録'
const description = '冬の星座を\n紹介します。'
const said = (text: string): StoredTranslation => ({
  kind: 'translated',
  texts: [text],
})
let publicVersion = ''
async function keep(
  sentence: string,
  translation: StoredTranslation,
  page?: number,
) {
  const key = await pageKeyOf({
    sentences: [sentence],
    target: 'en',
    version: TRANSLATION_VERSION,
  })
  await saveLinkedTranslation(db, {
    deckId: 'talk',
    key,
    translation,
    now: 1,
    seen: page ? { deploymentId: publicVersion, pages: [page] } : undefined,
  })
}

beforeAll(async () => {
  await applyMigrations(db)
  await signIn(env)
  const id = await seedPublic(db, 'talk', 1, title)
  publicVersion = id
  await orm
    .update(deployments)
    .set({ description })
    .where(eq(deployments.id, id))
})
beforeEach(async () => {
  await orm.batch([
    orm.delete(deckTranslations),
    orm.delete(slideTranslations),
    orm.delete(pageTranslations),
  ])
})
afterAll(() => platform.dispose())

/** The title and the description as they stand in the page, and its head. */
async function read(
  headers: Record<string, string>,
  search = '',
  settings = env,
  path = '/@owner/talk',
) {
  const response = await server.fetch(
    new Request(`${TEST_ORIGIN}${path}${search}`, { headers }),
    settings,
  )
  expect(response.status).toBe(200)
  const html = await response.text()
  const nodes = parseDocument(html).children
  const part = (
    selector: (node: { name: string; class?: string }) => boolean,
  ) => {
    const element = DomUtils.findOne(
      ({ name, attribs }) => selector({ name, class: attribs.class }),
      nodes,
    )
    if (!element) throw new Error('Missing')
    return {
      text: DomUtils.textContent(element),
      original: element.attribs['data-original'],
      held: 'data-translation-hold' in element.attribs,
    }
  }
  const mark = DomUtils.findOne(
    ({ attribs }) => 'data-translation-mark' in attribs,
    nodes,
  )
  const kept = DomUtils.findOne(
    ({ attribs }) => 'data-kept-translations' in attribs,
    nodes,
  )
  return {
    /** What came for the slides themselves. */
    pages: kept ? parseKeptPages(DomUtils.textContent(kept)) : null,
    html,
    /** Whether it can be seen that this is a translation, without any script. */
    isMarked: !!mark && !('data-idle' in mark.attribs),
    heading: part((node) => node.name === 'h1'),
    summary: part((node) => node.class === 'viewer-description'),
    head: html.slice(0, html.indexOf('</head>')),
  }
}
const english = { 'Accept-Language': 'en' }

test('F50-AC285, F50-AC286: Given a title and a description whose translations are kept, When a reader of the other language opens the page, Then both are translated in it from the start, as text, beside the words of the author, while the tab and what is shared keep these', async () => {
  await keep(title, said('Watching <i>stars</i> & notes'))
  await keep('冬の星座を 紹介します。', said('Winter constellations.'))
  const { heading, summary, head, isMarked } = await read(english)
  expect(isMarked).toBe(true)
  expect(heading).toEqual({
    text: 'Watching <i>stars</i> & notes',
    original: title,
    held: false,
  })
  expect(summary).toEqual({
    text: 'Winter constellations.',
    original: description,
    held: false,
  })
  expect(head).toContain('星空の')
  expect(head).not.toContain('Watching')
  expect(head).not.toContain('Winter')
})

test('F50-AC287: Given a title that cannot be translated and a description that nobody asked about, When the page is opened, Then the title is there at once in its own words, and the description waits as before', async () => {
  await keep(title, { kind: 'untranslatable' })
  const { heading, summary, isMarked } = await read(english)
  expect(isMarked).toBe(false)
  expect(heading).toEqual({ text: title, original: undefined, held: false })
  expect(summary).toEqual({
    text: description,
    original: undefined,
    held: true,
  })
})

test('F50-AC287: Given a title that cannot be translated, When somebody opens the page and tells no language, Then it is there at once as well', async () => {
  const code = 'npm install slide'
  await orm
    .update(deployments)
    .set({ title: code })
    .where(eq(deployments.deck_id, 'talk'))
  const key = await pageKeyOf({
    sentences: [code],
    target: 'ja',
    version: TRANSLATION_VERSION,
  })
  const translation = { kind: 'untranslatable' } as const
  await saveLinkedTranslation(db, { deckId: 'talk', key, translation, now: 1 })
  expect((await read({})).heading).toEqual({
    text: code,
    original: undefined,
    held: false,
  })
  await orm
    .update(deployments)
    .set({ title })
    .where(eq(deployments.deck_id, 'talk'))
})

test('F50-AC286, F50-AC288: Given a kept translation, When somebody asks for the page and tells no language, Then its words are those of the author, and one of the ways to tell it is enough for the translation', async () => {
  // The language of a page for whom tells none is Japanese.
  await orm
    .update(deployments)
    .set({ title: 'Watching stars' })
    .where(eq(deployments.deck_id, 'talk'))
  const key = await pageKeyOf({
    sentences: ['Watching stars'],
    target: 'ja',
    version: TRANSLATION_VERSION,
  })
  await saveLinkedTranslation(db, {
    deckId: 'talk',
    key,
    translation: said('星を見る'),
    now: 1,
  })
  const seen = { deploymentId: publicVersion, pages: [1] }
  const slide = await pageKeyOf({
    sentences: ['Look up'],
    target: 'ja',
    version: TRANSLATION_VERSION,
  })
  await saveLinkedTranslation(db, {
    deckId: 'talk',
    key: slide,
    translation: said('見上げる'),
    now: 1,
    seen,
  })
  const words = async (headers: Record<string, string>, search?: string) => {
    const { heading, pages } = await read(headers, search)
    // The slides themselves go by the same rule (F50-AC288).
    expect(pages === null).toBe(heading.original === undefined)
    return heading.text
  }
  expect(await words({})).toBe('Watching stars')
  expect(await words({}, '?lang=')).toBe('Watching stars')
  expect(await words({ 'Accept-Language': 'ja' })).toBe('星を見る')
  expect(await words({ Cookie: 'language=ja' })).toBe('星を見る')
  expect(await words({}, '?lang=ja')).toBe('星を見る')
  await orm
    .update(deployments)
    .set({ title })
    .where(eq(deployments.deck_id, 'talk'))
})

test('F50-AC102: Given a kept translation, When its author stops translation, or it is not set up, Then the page has the words of the author and waits for nothing', async () => {
  await keep(title, said('Watching stars'))
  await setTranslationAllowed(db, OWNER_ID, false, 1)
  const own = { text: title, original: undefined, held: false }
  expect((await read(english)).heading).toEqual(own)
  await setTranslationAllowed(db, OWNER_ID, true, 2)
  expect((await read(english)).heading.text).toBe('Watching stars')
  const { TRANSLATION_LIMITS: _off, ...unset } = env
  expect((await read(english, '', unset as Env)).heading).toEqual(own)
})

test('F50-AC288: Given pages of the slides whose translations are kept, or that have none to make, When a reader of the other language opens one, Then those of it and of the two after it come along, to be opened by their words alone, and to somebody who tells no language none come', async () => {
  await keep('一枚目', said('The first </script>'), 1)
  await keep('コード', { kind: 'untranslatable' }, 3)
  await keep('四枚目', said('The fourth'), 4)
  await keep('消した段落', said('A paragraph that is gone'))
  const opened = async (
    path?: string,
    headers: Record<string, string> = english,
  ) => {
    const { pages, html } = await read(headers, '', env, path)
    expect(html).not.toMatch(/The first|The fourth|gone/)
    const words = ['一枚目', 'コード', '四枚目', '消した段落']
    const hashes = await Promise.all(words.map((text) => pageHashOf([text])))
    return pages && hashes.map((hash) => openKept(pages, hash))
  }
  const [first, code, fourth] = [['The first </script>'], null, ['The fourth']]
  expect(await opened()).toEqual([first, code, undefined, undefined])
  expect(await opened('/@owner/talk/3')).toEqual([
    undefined,
    code,
    fourth,
    undefined,
  ])
  expect(await opened('/@owner/talk/5')).toBeNull()
  expect(await opened(undefined, {})).toBeNull()
})

test('F50-AC288: Given a page whose translation is recorded, When the stream that records them is switched off, Then it goes on coming along, and the reader asks by the other way for the rest', async () => {
  await keep('一枚目', said('The first'), 1)
  const hash = await pageHashOf(['一枚目'])
  const streams = '&quot;stream&quot;:true'
  for (const flag of ['on', 'off']) {
    const settings = { ...env, TRANSLATION_STREAM: flag } as unknown as Env
    const { pages, html } = await read(english, '', settings)
    expect(html.includes(streams), flag).toBe(flag === 'on')
    expect(pages && openKept(pages, hash), flag).toEqual(['The first'])
  }
})
