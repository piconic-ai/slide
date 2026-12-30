import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import {
  accounts,
  authorshipDisputes,
  externalSlides,
  slideTranslations,
} from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { markAccountDeleted, markDeckDeleted } from '../decks/deletion-store'
import { decideAuthorshipDispute } from '../operator/authorship-store'
import { getPlatformProxy } from '../test-platform'
import {
  findLinkedTranslation,
  saveLinkedTranslation,
  type SeenAs,
} from '../translations/deck-link-store'
import { pageKeyOf } from '../translations/page-key'
import { TRANSLATION_VERSION } from '../translations/prompt'
import { findPageTranslation, savePageTranslation } from '../translations/store'
import { applyAuthorCommand } from './author'
import { readPublication, saveTransition } from './store'
import { saveSuspension } from './suspension-store'
import { saveTakedown } from './takedown-store'
import {
  linkedDeckIds,
  OWNER_ID,
  resetTables,
  seedDeployment,
  seedPublic,
} from './test-support'
import { decideAuthor } from './transitions'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const orm = drizzle(db)
const target = { deckId: 'a', ownerUserId: OWNER_ID, now: 10 }
const translation = { kind: 'translated', texts: ['Start'] } as const
const key = (text: string) =>
  pageKeyOf({ sentences: [text], target: 'en', version: TRANSLATION_VERSION })
const save = async (deckId: string, text: string, seen?: SeenAs) =>
  saveLinkedTranslation(db, {
    deckId,
    key: await key(text),
    translation,
    now: 2,
    seen,
  })
/** The first page of the slides, while this version of them is on the screen. */
const firstPage = (deploymentId: string) => ({ deploymentId, pages: [1] })
/** The versions whose pages are known (F50-AC288). Their ids are random, so they have no order. */
async function versionsKnown() {
  const rows = await orm
    .select({ version: slideTranslations.deployment_id })
    .from(slideTranslations)
  return new Set(rows.map((row) => row.version))
}
/** The version of `a` that is public at first. */
let publicVersion: string

async function expectLinkedDecks(text: string, ids: string[]) {
  expect(await linkedDeckIds(db, [text])).toEqual(ids)
  expect(await findPageTranslation(db, await key(text))).toEqual(
    ids.length ? translation : null,
  )
}

const pause = () =>
  applyAuthorCommand(db, {
    ...target,
    command: { kind: 'pause' },
    expectedRevision: 0,
  })
const hide = () =>
  saveTakedown(db, {
    deckId: 'a',
    from: null,
    next: { hiddenAt: 10, operator: 'op', reason: 'abuse' },
  })
const suspend = () =>
  saveSuspension(db, {
    userId: OWNER_ID,
    from: null,
    next: { suspendedAt: 10, operator: 'op', reason: 'abuse' },
  })

beforeAll(() => applyMigrations(db))
beforeEach(async () => {
  await resetTables(db)
  publicVersion = await seedPublic(db, 'a', 1, null)
  await save('a', '開始', firstPage(publicVersion))
  await expectLinkedDecks('開始', ['a'])
  await savePageTranslation(db, { key: await key('以前'), translation, now: 1 })
})
afterAll(() => platform.dispose())

test.each([
  ['paused', pause],
  ['deleted', () => markDeckDeleted(db, target)],
  ['hidden', hide],
  ['suspended', suspend],
] as const)(
  'F50-AC260 F50-AC261 F50-AC263 F50-AC265 F50-AC288: Given a public deck with a translation of its first page, When %s, Then its link, page and translation disappear, late saves fail to restore them and legacy rows survive',
  async (_, stop) => {
    expect(await versionsKnown()).toEqual(new Set([publicVersion]))
    await stop()
    await expectLinkedDecks('開始', [])
    expect(await versionsKnown()).toEqual(new Set())
    await save('a', '開始', firstPage(publicVersion))
    await expectLinkedDecks('開始', [])
    expect(await versionsKnown()).toEqual(new Set())
    expect(await findPageTranslation(db, await key('以前'))).toEqual(
      translation,
    )
  },
)

test('F50-AC262: Given two public decks sharing a translation, When each stops in turn, Then only the last removal deletes the translation', async () => {
  await seedPublic(db, 'b', 1, null)
  await findLinkedTranslation(db, 'b', await key('開始'))
  await expectLinkedDecks('開始', ['a', 'b'])
  expect(await hide()).toBe(true)
  await expectLinkedDecks('開始', ['b'])
  expect(await markDeckDeleted(db, { ...target, deckId: 'b' })).toBe('deleted')
  await expectLinkedDecks('開始', [])
})

test('F50-AC288: Given pages of two public decks, When a newer version of one takes its place, Then the pages of the older are gone, a tab that still shows it adds none, and those of the newer and of the other deck are kept', async () => {
  const other = await seedPublic(db, 'b', 1, null)
  await save('b', '開始', firstPage(other))
  const newer = await seedDeployment(db, 'a')
  expect(
    await applyAuthorCommand(db, {
      ...target,
      command: { kind: 'publish', deploymentId: newer },
      expectedRevision: 0,
    }),
  ).toMatchObject({ kind: 'applied' })
  expect(await versionsKnown()).toEqual(new Set([other]))
  await save('a', '開始', firstPage(publicVersion))
  expect(await versionsKnown()).toEqual(new Set([other]))
  await save('a', '開始', firstPage(newer))
  expect(await versionsKnown()).toEqual(new Set([other, newer]))
  await expectLinkedDecks('開始', ['a', 'b'])
})

test('F50-AC260: Given a translated deck, When a newer version wins against a stale pause, Then both writes leave its link and translation intact', async () => {
  const from = await readPublication(db, 'a', OWNER_ID)
  if (!from) throw new Error('Missing publication')
  const pauseDecision = decideAuthor(from, { kind: 'pause' }, from.revision)
  if (pauseDecision.kind !== 'apply') throw new Error('Expected a pause')
  const deploymentId = await seedDeployment(db, 'a')
  expect(
    await applyAuthorCommand(db, {
      ...target,
      command: { kind: 'publish', deploymentId },
      expectedRevision: from.revision,
    }),
  ).toMatchObject({ kind: 'applied' })
  await expectLinkedDecks('開始', ['a'])
  expect(
    await saveTransition(db, {
      ...target,
      from,
      transition: pauseDecision.transition,
    }),
  ).toBe(false)
  await expectLinkedDecks('開始', ['a'])
})

test.each([
  ['suspension', suspend],
  ['account deletion', () => markAccountDeleted(db, target)],
] as const)(
  'F50-AC261 F50-AC262 F50-AC265: Given two decks of one author and another author sharing a translation, When %s occurs, Then only the other author’s links and the shared and legacy translations remain',
  async (_, stop) => {
    await seedPublic(db, 'b', 1, null)
    await seedPublic(db, 'c', 1, null, 'other')
    await save('b', '終了')
    await save('a', '共通')
    await save('b', '共通')
    await save('c', '共通')
    await expectLinkedDecks('共通', ['a', 'b', 'c'])
    await stop()
    await expectLinkedDecks('開始', [])
    await expectLinkedDecks('終了', [])
    await expectLinkedDecks('共通', ['c'])
    expect(await findPageTranslation(db, await key('以前'))).toEqual(
      translation,
    )
  },
)

test('F50-AC261 F50-AC262 F50-AC265: Given an already suspended author, When another suspension loses the race, Then it returns false and leaves the remaining translation and link intact', async () => {
  await seedPublic(db, 'b', 1, null, 'other')
  await findLinkedTranslation(db, 'b', await key('開始'))
  expect(await suspend()).toBe(true)
  await expectLinkedDecks('開始', ['b'])
  expect(await suspend()).toBe(false)
  await expectLinkedDecks('開始', ['b'])
  expect(await findPageTranslation(db, await key('以前'))).toEqual(translation)
})

test('F50-AC261 F50-AC265: Given a registration with a linked translation, When the operator accepts an authorship dispute, Then deletion releases the translation and keeps the legacy row', async () => {
  const url = 'https://example.com/talk'
  await orm.batch([
    orm
      .insert(accounts)
      .values({ user_id: 'other', handle: 'other', created_at: 1 }),
    orm.insert(externalSlides).values({
      deck_id: 'a',
      source_url: url,
      normalized_url: url,
      title: 'Talk',
      published_at: 1,
    }),
    orm.insert(authorshipDisputes).values({
      id: 'claim',
      deck_id: 'a',
      claimant_user_id: 'other',
      verification_code: 'code',
      created_at: 2,
      requested_at: 3,
    }),
  ])
  expect(await decideAuthorshipDispute(db, 'claim', 'accepted', 10)).toBe(true)
  await expectLinkedDecks('開始', [])
  expect(await findPageTranslation(db, await key('以前'))).toEqual(translation)
})
