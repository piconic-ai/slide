import { and, eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import {
  deckTranslations as links,
  pageTranslations as pages,
} from '../db/schema'
import type { Lang } from '../site/i18n'
import { sourceLangFor } from './page-key'
import { readTranslation, type StoredTranslation } from './store'

/**
 * Every translation that is kept for a deck in a reader's language, by the hash of
 * its sentences. A page of the deck is built before anybody can tell which of them
 * will be read, so all are read at once, with the other queries of that page.
 */
export async function readKeptTranslations(
  db: D1Database,
  {
    deckId,
    target,
    version,
  }: Readonly<{
    deckId: string
    target: Lang
    version: string
  }>,
): Promise<ReadonlyMap<string, StoredTranslation>> {
  const rows = await drizzle(db)
    .select({
      pageHash: pages.page_hash,
      outcome: pages.outcome,
      texts: pages.texts,
    })
    .from(links)
    .innerJoin(
      pages,
      and(
        eq(links.page_hash, pages.page_hash),
        eq(links.source_lang, pages.source_lang),
        eq(links.target_lang, pages.target_lang),
        eq(links.version, pages.version),
      ),
    )
    .where(
      and(
        eq(links.deck_id, deckId),
        eq(links.source_lang, sourceLangFor(target)),
        eq(links.target_lang, target),
        eq(links.version, version),
      ),
    )
  const kept = new Map<string, StoredTranslation>()
  for (const row of rows) {
    const answer = readTranslation(row)
    if (answer) kept.set(row.pageHash, answer)
  }
  return kept
}
