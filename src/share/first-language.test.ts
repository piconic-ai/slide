import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import server from '../app/routes'
import { keepCover } from '../covers/test-kept-cover'
import { translateShotTexts } from '../covers/translated-shot-routes'
import { applyMigrations } from '../db/test-migrations'
import { deckIdSchema } from '../decks/deck-id'
import {
  OWNER_ID,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'
import {
  parseTranslationLimits,
  type TranslationLimitsOn,
} from '../translations/limits'
import { saveLinkedTranslation } from '../translations/deck-link-store'
import { pageKeyOf } from '../translations/page-key'
import { type ChatMessage, TRANSLATION_VERSION } from '../translations/prompt'
import { modelLines, readModelInput } from '../translations/test-model'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const run = vi.fn(async (_: string, input: { messages: ChatMessage[] }) => {
  const { pages } = readModelInput(input.messages)
  const content = modelLines(pages, 'ja', () => 'Words in English')
  return { choices: [{ message: { content } }] }
})
const env = {
  ...testEnv(platform.env),
  AI: { run },
  CONTENT_ORIGIN: 'https://content.example',
  TRANSLATED_COVER_SHOTS: 'on',
  // Without it the slides are held back, and there is no picture (F03-AC290).
  TRANSLATION_STREAM: 'on',
  TRANSLATION_LIMITS: {
    uncheckedSentencesAccepted: true,
    monthlyBudgetUnits: 100,
    authorMonthlyBudgetUnits: 100,
    unitsPerMillionChars: 100,
    authorWindowSeconds: 60,
    authorPagesPerWindow: 10,
    maxSentences: 10,
    maxSentenceChars: 100,
    maxTotalChars: 1000,
  },
} as unknown as Env
const limits = parseTranslationLimits(
  env.TRANSLATION_LIMITS,
) as TranslationLimitsOn

beforeAll(async () => {
  await applyMigrations(db)
  await signIn(env)
})
afterAll(() => platform.dispose())

/** What stands in the place of the slides, and how many pages of words go with it. */
async function opened(path: string, headers: Record<string, string>) {
  const request = new Request(TEST_ORIGIN + path, { headers })
  const html = await (await server.fetch(request, env)).text()
  const tag = /<img\b[^>]*class="first-picture"[^>]*>/.exec(html)?.[0]
  const words = /data-kept-translations="">([^<]*)</.exec(html)?.[1] ?? '{}'
  return {
    picture: tag && /\bsrc="([^"]*)"/.exec(tag)?.[1],
    pages: Object.keys(JSON.parse(words)).length,
    /** Whether it stays until the slides are translated. */
    waits: /<iframe\b[^>]* data-words-kept=""/.test(html),
  }
}
const inEnglish = { 'Accept-Language': 'en' }

/** Takes the words of a page as a picture of it does. */
const takeWords = (deckId: string, deploymentId: string, page?: number) =>
  translateShotTexts(
    env,
    limits,
    {
      ownerUserId: OWNER_ID,
      deckId: deckIdSchema.parse(deckId),
      target: page
        ? { kind: 'page', deploymentId, page }
        : { kind: 'cover', deploymentId },
    },
    ['本文 ' + (page ?? 1)],
    'en',
  )

test('F50-AC301: Given a cover that was taken in English for a list, When the slides are opened in English for the first time, Then what stands in their place is in English and their words come along, and for others nothing changes', async () => {
  const id = await seedPublic(db, 'taken', 1, '題名')
  const own = `/covers/small/960/${id}.webp`
  expect(await opened('/@owner/taken', inEnglish)).toEqual({
    picture: own,
    pages: 0,
    waits: false,
  })
  expect(await takeWords('taken', id)).toMatchObject({ kind: 'translated' })
  await keepCover(env, 'taken', id, 'en')
  const english = `/covers/small/960/en/${id}.webp`
  expect(await opened('/@owner/taken', inEnglish)).toEqual({
    picture: english,
    pages: 1,
    waits: true,
  })
  expect(await opened('/@owner/taken/1', inEnglish)).toMatchObject({
    picture: english,
    waits: true,
  })
  // Another language, one who tells none, and another page.
  for (const [path, headers, picture] of [
    ['/@owner/taken', { 'Accept-Language': 'ja' }, own],
    ['/@owner/taken', {}, own],
    ['/@owner/taken?lang=en', {}, english],
    ['/@owner/taken/2', inEnglish, undefined],
  ] as const) {
    const waits = picture === english
    expect(await opened(path, headers), path).toMatchObject({ picture, waits })
  }
})

test('F50-AC301: Given slides of which only the cover is kept in English, or only the words of the first page, When they are opened in English, Then what stands in their place is the original, which does not change twice', async () => {
  const pictured = await seedPublic(db, 'pictured', 1, '題名')
  await keepCover(env, 'pictured', pictured, 'en')
  // The words of another page are none of the first.
  await takeWords('pictured', pictured, 3)
  const worded = await seedPublic(db, 'worded', 1, '題名')
  await takeWords('worded', worded)
  // More than goes along with a page.
  const long = await seedPublic(db, 'long', 1, '題名')
  await keepCover(env, 'long', long, 'en')
  const key = await pageKeyOf({
    sentences: ['長い本文'],
    target: 'en',
    version: TRANSLATION_VERSION,
  })
  await saveLinkedTranslation(db, {
    deckId: 'long',
    key,
    translation: { kind: 'translated', texts: ['x'.repeat(30_000)] },
    now: 1,
    seen: { deploymentId: long, pages: [1] },
  })
  for (const [deck, id, waits] of [
    ['pictured', pictured, false],
    ['long', long, false],
    // From the original to the translation there is one change alone.
    ['worded', worded, true],
  ] as const)
    expect(await opened('/@owner/' + deck, inEnglish)).toMatchObject({
      picture: `/covers/small/960/${id}.webp`,
      waits,
    })
})
