import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm'
import { drizzle, type DrizzleD1Database } from 'drizzle-orm/d1'
import { keptCovers } from '../covers/kept-shot-store'
import { translatedImageShotKey } from '../covers/translated-image-shot'
import {
  decks,
  deckTranslations as links,
  deployments,
  pageTranslations as pages,
  translationOptOuts,
} from '../db/schema'
import { notHidden } from '../publication/visibility-store'
import type { Lang } from '../site/i18n'
import {
  type KeptSlides,
  type ShownSlide,
  inLanguage,
} from '../site/shown-slide'
import { listTranslationCaps } from '../translations/list-translation-caps'
import { pageHashOf, sourceLangFor } from '../translations/page-key'
import { TRANSLATION_VERSION } from '../translations/prompt'
import { askedWords } from '../translations/shown-words'
import type { ReceiveCaps } from '../translations/receive-caps'
import { normalizeSentence } from '../translations/sentences'
import { mayDiffer } from '../translations/source-language'
import { readTranslation } from '../translations/store'
import { maxTitleEligibilityIds } from '../translations/title-limits'
import { writtenNames } from '../translations/words-store'
import type { KeptCovers } from './cover'
import { keptText } from './kept-text'
import { readyListedVersion } from './listed-source-store'
import { viewerTextRequest } from './viewer-text-translation'

type Titled = Pick<ShownSlide, 'title' | 'cover'> &
  Partial<Pick<ShownSlide, 'event'>>

function requestedTitles(
  slides: readonly Titled[],
  target: Lang,
  caps: ReceiveCaps,
) {
  const titles = new Map<string, string>()
  for (const { title, cover } of slides) {
    if (cover?.kind !== 'deployment') continue
    if (viewerTextRequest(title, target, caps)) titles.set(cover.id, title)
  }
  return titles
}

/**
 * What is kept of these titles, each asked for by its public version and its hash. All
 * that keeps one from going along is decided here, before they are counted: slides
 * without a title among them, for which lists show their address (F50-AC98).
 */
const linkedTitles = (
  db: DrizzleD1Database,
  asked: readonly (readonly string[])[],
  target: Lang,
) =>
  db
    .select({
      id: deployments.id,
      pageHash: pages.page_hash,
      outcome: pages.outcome,
      texts: pages.texts,
    })
    .from(sql`json_each(${JSON.stringify(asked)}) AS asked`)
    .innerJoin(deployments, eq(deployments.id, sql`asked.value ->> 0`))
    .innerJoin(decks, readyListedVersion)
    .innerJoin(
      links,
      and(
        eq(links.deck_id, decks.id),
        eq(links.page_hash, sql`asked.value ->> 1`),
        eq(links.source_lang, sourceLangFor(target)),
        eq(links.target_lang, target),
        eq(links.version, TRANSLATION_VERSION),
      ),
    )
    .innerJoin(
      pages,
      and(
        eq(links.page_hash, pages.page_hash),
        eq(links.source_lang, pages.source_lang),
        eq(links.target_lang, pages.target_lang),
        eq(links.version, pages.version),
      ),
    )
    .leftJoin(
      translationOptOuts,
      eq(translationOptOuts.user_id, decks.owner_user_id),
    )
    .where(
      and(
        eq(pages.outcome, 'translated'),
        isNotNull(deployments.title),
        isNull(translationOptOuts.user_id),
        notHidden,
      ),
    )
    // The first of the list.
    .orderBy(sql`asked.key`)
    .limit(maxTitleEligibilityIds)

/**
 * The covers that may be in another language than the reader's, each by its version and
 * by what a picture of today is called. The script of a list asks for no others either
 * (F50-AC295).
 */
async function requestedCovers(slides: readonly Titled[], language: Lang) {
  const ids = new Set<string>()
  for (const { cover, title } of slides) {
    if (cover?.kind !== 'deployment') continue
    if (!mayDiffer(title, language)) continue
    ids.add(cover.id)
  }
  return Promise.all(
    [...ids].map(async (deploymentId) => {
      const key = await translatedImageShotKey(
        { kind: 'cover', deploymentId },
        language,
      )
      return [deploymentId, key.tag]
    }),
  )
}

/** All in one round trip. */
async function readAll(
  database: D1Database,
  asked: Readonly<{
    titles: readonly (readonly string[])[]
    covers: readonly (readonly string[])[]
    events: readonly string[]
  }>,
  language: Lang,
) {
  const db = drizzle(database)
  const [rows, images, events] = await db.batch([
    linkedTitles(db, asked.titles, language),
    keptCovers(db, asked.covers, language),
    writtenNames(db, asked.events, language),
  ])
  return { rows, images, events }
}

/**
 * What is kept in the reader's language of the slides in some lists: their titles and
 * the names of their events, as the pages of those slides have them from the start
 * (F50-AC285, F50-AC313), and their covers (F50-AC300). It is read at once, before
 * anybody can tell which will be opened (F53-AC18). Lists with nothing that may be in
 * another language ask for nothing.
 */
export async function readKeptSlides(
  env: Env,
  slides: readonly Titled[],
  target: Lang,
): Promise<KeptSlides> {
  const nothing: KeptSlides = {
    language: target,
    titles: new Map(),
    covers: new Set(),
    events: new Map(),
  }
  const caps = listTranslationCaps(env.TRANSLATION_LIMITS)
  if (!caps) return nothing
  const titles = requestedTitles(slides, target, caps)
  const flag: string = env.TRANSLATED_COVER_SHOTS
  const isTaken = flag === 'on'
  const covers = isTaken ? await requestedCovers(slides, target) : []
  // As on the pages of the slides (src/translations/words-shared-routes.ts).
  const name = isTaken ? slides.flatMap(({ event }) => event ?? []) : []
  const { name: events } = askedWords({ name, text: [] }, target, caps)
  if (!titles.size && !covers.length && !events.length) return nothing

  const pairs = await Promise.all(
    [...titles].map(async ([id, title]) => [
      id,
      await pageHashOf([normalizeSentence(title)]),
    ]),
  )
  const asked = { titles: pairs, covers, events }
  const { rows, images, ...written } = await readAll(env.DB, asked, target)
    // The lists are there without them.
    .catch(() => ({ rows: [], images: [], events: [] }))

  const translated = new Map<string, string>()
  for (const row of rows) {
    const answer = readTranslation(row)
    if (!answer) continue
    const result = await keptText(titles.get(row.id) ?? null, {
      target,
      caps,
      kept: new Map([[row.pageHash, answer]]),
    })
    if (result?.kind === 'translated') translated.set(row.id, result.text)
  }
  return {
    language: target,
    titles: translated,
    covers: new Set(images.map(({ id }) => id)),
    events: new Map(
      written.events.map(({ words, translated }) => [words, translated!]),
    ),
  }
}

/** The same for the slides of posters, and of any lists like them. */
export async function withKeptSlides<
  P extends Readonly<{ slides: readonly ShownSlide[] }>,
>(env: Env, posters: readonly P[], target: Lang): Promise<P[]> {
  const kept = await readKeptSlides(
    env,
    posters.flatMap(({ slides }) => slides),
    target,
  )
  return posters.map((poster) => ({
    ...poster,
    slides: poster.slides.map((slide) => inLanguage(slide, kept)),
  }))
}

/**
 * Which of these slides have their cover kept in the language of a reader, for lists that
 * show it whole (F50-AC317), and for the page of the slides themselves.
 */
export async function readKeptCovers(
  env: Env,
  slides: readonly Readonly<{
    title: string | null
    deploymentId: string | null
  }>[],
  language: Lang,
): Promise<KeptCovers> {
  const none: KeptCovers = { language, covers: new Set() }
  const flag: string = env.TRANSLATED_COVER_SHOTS
  if (flag !== 'on' || !listTranslationCaps(env.TRANSLATION_LIMITS)) return none
  const titled = slides.flatMap(({ title, deploymentId: id }) =>
    id
      ? [{ title: title ?? '', cover: { kind: 'deployment', id } as const }]
      : [],
  )
  const asked = await requestedCovers(titled, language)
  if (!asked.length) return none
  try {
    const found = await keptCovers(drizzle(env.DB), asked, language)
    return { language, covers: new Set(found.map(({ id }) => id)) }
  } catch {
    // The lists are there without them.
    return none
  }
}
