import { and, between, eq, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import {
  deckTranslations as links,
  pageTranslations as translations,
  slideTranslations as slides,
} from '../db/schema'
import type { Lang } from '../site/i18n'
import { sourceLangFor } from './page-key'
import { readTranslation, type StoredTranslation } from './store'

/** Translations by the hash of what they translate. */
export type Kept = ReadonlyMap<string, StoredTranslation>

/**
 * What is kept for a deck in a reader's language: of the texts that the service can
 * name by their hashes, and of some pages of the slides, as they were asked for while
 * the version now public was on the screen. A version that was replaced, and words of
 * an article that are gone, stay linked to the deck, and are nobody's to read any more
 * (F50-AC288).
 */
export async function readKeptTranslations(
  db: D1Database,
  input: Readonly<{
    deckId: string
    deploymentId: string
    /** Of its title and its description. */
    hashes: readonly string[]
    /** Of the slides, the first and the last. */
    pages: readonly [number, number]
    target: Lang
    version: string
  }>,
): Promise<
  Readonly<{
    texts: Kept
    slides: Kept
    /** By which of these the first of those pages is found: it may say one thing or another. */
    opened: readonly string[]
  }>
> {
  const { target, version } = input
  const orm = drizzle(db)
  const answer = {
    pageHash: translations.page_hash,
    outcome: translations.outcome,
    texts: translations.texts,
  }
  const translates = (of: typeof links | typeof slides) =>
    and(
      eq(of.page_hash, translations.page_hash),
      eq(of.source_lang, translations.source_lang),
      eq(of.target_lang, translations.target_lang),
      eq(of.version, translations.version),
    )
  const inLanguage = (of: typeof links | typeof slides) =>
    and(
      eq(of.source_lang, sourceLangFor(target)),
      eq(of.target_lang, target),
      eq(of.version, version),
    )
  const [ofTexts, ofSlides] = await orm.batch([
    orm
      .select(answer)
      .from(links)
      .innerJoin(translations, translates(links))
      .where(
        and(
          eq(links.deck_id, input.deckId),
          inLanguage(links),
          sql`${links.page_hash} IN (SELECT value FROM json_each(${JSON.stringify(input.hashes)}))`,
        ),
      ),
    // The page that is opened comes first, and what was first recorded of it, should
    // not all of them fit.
    orm
      .select({ ...answer, page: slides.page })
      .from(slides)
      .innerJoin(translations, translates(slides))
      .where(
        and(
          eq(slides.deployment_id, input.deploymentId),
          between(slides.page, ...input.pages),
          inLanguage(slides),
        ),
      )
      .orderBy(slides.page, sql`${slides}.rowid`),
  ])
  const opened = ofSlides.filter(({ page }) => page === input.pages[0])
  return {
    texts: keptOf(ofTexts),
    slides: keptOf(ofSlides),
    opened: opened.map(({ pageHash }) => pageHash),
  }
}

function keptOf(rows: readonly Readonly<{ pageHash: string }>[]): Kept {
  const kept = new Map<string, StoredTranslation>()
  for (const row of rows) {
    const answer = readTranslation(row)
    if (answer) kept.set(row.pageHash, answer)
  }
  return kept
}
