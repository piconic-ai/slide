import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import {
  decks,
  deckTranslations as links,
  deployments,
  pageTranslations as pages,
  translationOptOuts,
} from '../db/schema'
import { notHidden } from '../publication/visibility-store'
import type { Lang } from '../site/i18n'
import { type KeptTitles, type ShownSlide, titled } from '../site/shown-slide'
import { listTranslationCaps } from '../translations/list-translation-caps'
import { pageHashOf, sourceLangFor } from '../translations/page-key'
import { TRANSLATION_VERSION } from '../translations/prompt'
import type { ReceiveCaps } from '../translations/receive-caps'
import { normalizeSentence } from '../translations/sentences'
import { readTranslation } from '../translations/store'
import { maxTitleEligibilityIds } from '../translations/title-limits'
import { keptText } from './kept-text'
import { readyListedVersion } from './listed-source-store'
import { viewerTextRequest } from './viewer-text-translation'

type Titled = Pick<ShownSlide, 'title' | 'cover'>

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
const linkedTitles = async (
  db: D1Database,
  asked: readonly (readonly string[])[],
  target: Lang,
) =>
  drizzle(db)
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
 * The titles of slides in some lists, as the pages of those slides have them from the
 * start (F50-AC285): read at once, before anybody can tell which will be opened
 * (F53-AC18). Lists whose titles are all in the reader's language ask for nothing.
 */
export async function readKeptTitles(
  env: Env,
  slides: readonly Titled[],
  target: Lang,
): Promise<KeptTitles> {
  const caps = listTranslationCaps(env.TRANSLATION_LIMITS)
  if (!caps) return new Map()
  const titles = requestedTitles(slides, target, caps)
  if (!titles.size) return new Map()

  const pairs = await Promise.all(
    [...titles].map(async ([id, title]) => [
      id,
      await pageHashOf([normalizeSentence(title)]),
    ]),
  )
  const rows = await linkedTitles(env.DB, pairs, target)
    // The lists are there without them.
    .catch(() => [])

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
  return translated
}

/** The same for the slides of posters, and of any lists like them. */
export async function withKeptTitles<
  P extends Readonly<{ slides: readonly ShownSlide[] }>,
>(env: Env, posters: readonly P[], target: Lang): Promise<P[]> {
  const titles = await readKeptTitles(
    env,
    posters.flatMap(({ slides }) => slides),
    target,
  )
  return posters.map((poster) => ({
    ...poster,
    slides: poster.slides.map((slide) => titled(slide, titles)),
  }))
}
