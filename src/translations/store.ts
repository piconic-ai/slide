import { and, eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { z } from 'zod'
import { pageTranslations } from '../db/schema'
import type { PageKey } from './page-key'

/** What is kept for a page once the model has answered for it. */
export type StoredTranslation =
  | Readonly<{ kind: 'translated'; texts: readonly string[] }>
  | Readonly<{ kind: 'untranslatable' }>

const storedRow = z.discriminatedUnion('outcome', [
  z.object({ outcome: z.literal('untranslatable') }),
  z.object({ outcome: z.literal('translated'), texts: z.string() }),
])
export const sentences = z.array(z.string().min(1)).min(1)

export function readTranslation(row: unknown): StoredTranslation | null {
  const parsed = storedRow.safeParse(row)
  if (!parsed.success) return null
  if (parsed.data.outcome === 'untranslatable')
    return { kind: 'untranslatable' }

  try {
    const texts = sentences.safeParse(JSON.parse(parsed.data.texts))
    return texts.success ? { kind: 'translated', texts: texts.data } : null
  } catch {
    return null
  }
}

/** The stored answer for the key, or null when there is none or the row cannot be read. */
export async function findPageTranslation(
  db: D1Database,
  key: PageKey,
): Promise<StoredTranslation | null> {
  const row = await drizzle(db)
    .select({
      outcome: pageTranslations.outcome,
      texts: pageTranslations.texts,
    })
    .from(pageTranslations)
    .where(
      and(
        eq(pageTranslations.page_hash, key.pageHash),
        eq(pageTranslations.source_lang, key.sourceLang),
        eq(pageTranslations.target_lang, key.targetLang),
        eq(pageTranslations.version, key.version),
      ),
    )
    .get()
  return readTranslation(row)
}

/** Keeps the answer. A row already there for the key stays as it is. */
export async function savePageTranslation(
  db: D1Database,
  input: Readonly<{
    key: PageKey
    translation: StoredTranslation
    now: number
  }>,
): Promise<void> {
  const { key, translation, now } = input
  // A row this module could not read back would block the key for good.
  if (
    translation.kind === 'translated' &&
    !sentences.safeParse(translation.texts).success
  )
    throw new Error('A translation must hold at least one non-empty text')
  await drizzle(db)
    .insert(pageTranslations)
    .values({
      page_hash: key.pageHash,
      source_lang: key.sourceLang,
      target_lang: key.targetLang,
      version: key.version,
      outcome: translation.kind,
      texts:
        translation.kind === 'translated'
          ? JSON.stringify(translation.texts)
          : null,
      created_at: now,
    })
    .onConflictDoNothing()
}
