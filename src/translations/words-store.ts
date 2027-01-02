import {
  and,
  eq,
  exists,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  or,
  sql,
} from 'drizzle-orm'
import { drizzle, type DrizzleD1Database } from 'drizzle-orm/d1'
import { alias } from 'drizzle-orm/sqlite-core'
import {
  communities,
  events,
  relatedLinks,
  translatedWords as kept,
} from '../db/schema'
import { nextHomeGeneration } from '../site/home-generation-store'
import type { Lang } from '../site/i18n'
import { dueSince, type NamePart } from './name-plan'
import type { WrittenNames } from './name-prompt'
import type { KeptWords, WordsKind } from './shown-words'

const KINDS = ['name', 'text'] as const satisfies readonly WordsKind[]

type Words = Readonly<Record<WordsKind, readonly string[]>>

/** What is kept of these words, and which of them are to be asked for now. */
export async function readWords(
  database: D1Database,
  asked: Words,
  target: Lang,
  versions: Readonly<Record<WordsKind, string>>,
  now: number,
): Promise<Readonly<{ kept: KeptWords; missing: Words }>> {
  const pairs = KINDS.flatMap((kind) => asked[kind].map((one) => [kind, one]))
  const rows = await drizzle(database)
    .select({
      kind: kept.kind,
      words: kept.words,
      translated: kept.translated,
      version: kept.version,
      askedAt: kept.asked_at,
    })
    .from(sql`json_each(${JSON.stringify(pairs)}) AS asked`)
    .innerJoin(
      kept,
      and(
        eq(kept.kind, sql`asked.value ->> 0`),
        eq(kept.words, sql`asked.value ->> 1`),
        eq(kept.target_lang, target),
      ),
    )
    .all()
  const known = (kind: WordsKind) => {
    const found = new Map<string, string>()
    const settled = new Set<string>()
    for (const row of rows) {
      if (row.kind !== kind) continue
      if (row.translated !== null) found.set(row.words, row.translated)
      const isCurrent = found.has(row.words) && row.version === versions[kind]
      if (isCurrent || row.askedAt > dueSince(now)) settled.add(row.words)
    }
    return { found, missing: asked[kind].filter((one) => !settled.has(one)) }
  }
  const [name, text] = [known('name'), known('text')]
  return {
    kept: { name: name.found, text: text.found },
    missing: { name: name.missing, text: text.missing },
  }
}

/** How these names are written, of those that are: the rest have yet to be asked for. */
export const writtenNames = (
  db: DrizzleD1Database,
  names: readonly string[],
  target: Lang,
) =>
  db
    .select({ words: kept.words, translated: kept.translated })
    .from(sql`json_each(${JSON.stringify(names)}) AS asked`)
    .innerJoin(
      kept,
      and(
        eq(kept.words, sql`asked.value`),
        eq(kept.kind, 'name'),
        eq(kept.target_lang, target),
        isNotNull(kept.translated),
      ),
    )

/**
 * Takes words to ask for. Two pages at once do not get the same, and neither does one
 * that comes soon after the model could not be reached. What is written stays that of
 * its version until it is written anew.
 */
export async function claimWords(
  database: D1Database,
  input: Readonly<{
    kind: WordsKind
    words: readonly string[]
    target: Lang
    version: string
    now: number
  }>,
): Promise<readonly string[]> {
  const { kind, words, target, version, now } = input
  const rows = await drizzle(database)
    .insert(kept)
    .select(sql`
      SELECT value, ${kind}, ${target}, NULL, ${version}, ${now}
      FROM json_each(${JSON.stringify(words)}) WHERE true
    `)
    .onConflictDoUpdate({
      target: [kept.words, kept.kind, kept.target_lang],
      set: { asked_at: sql`excluded.asked_at` },
      setWhere: and(
        or(isNull(kept.translated), ne(kept.version, version)),
        lte(kept.asked_at, dueSince(now)),
      ),
    })
    .returning({ words: kept.words })
  return rows.map((row) => row.words)
}

/** One letter may be a part of any name, and read otherwise there. */
const isLongEnough = sql`length(${communities.name}) > 1`

/** The communities whose names are a part of any of these. */
export const readNameParts = (
  database: D1Database,
  names: readonly string[],
  { target, version }: Readonly<{ target: Lang; version: string }>,
): Promise<readonly NamePart[]> =>
  drizzle(database)
    .selectDistinct({
      name: communities.name,
      translated: kept.translated,
      isCurrent: sql`${kept.version} IS ${version}`.mapWith(Boolean),
      askedAt: kept.asked_at,
    })
    .from(communities)
    .leftJoin(
      kept,
      and(
        eq(kept.words, communities.name),
        eq(kept.kind, 'name'),
        eq(kept.target_lang, target),
      ),
    )
    .where(
      and(
        isLongEnough,
        sql`EXISTS (
          SELECT 1 FROM json_each(${JSON.stringify(names)}) AS asked
          WHERE instr(asked.value, ${communities.name}) > 0
            AND asked.value <> ${communities.name}
        )`,
      ),
    )
    .all()

/**
 * Keeps what has been written. A name may be on the top page, which visitors share, and
 * which is made anew for it.
 */
export async function saveWords(
  database: D1Database,
  input: Readonly<{ kind: WordsKind; target: Lang; version: string }>,
  written: WrittenNames,
): Promise<void> {
  if (!written.size) return
  const { kind, target, version } = input
  const db = drizzle(database)
  const keep = db
    .update(kept)
    .set({ translated: sql`answer.value ->> 1`, version })
    .from(sql`json_each(${JSON.stringify([...written])}) AS answer`)
    .where(
      and(
        eq(kept.words, sql`answer.value ->> 0`),
        eq(kept.kind, kind),
        eq(kept.target_lang, target),
      ),
    )
  await (kind === 'name' ? db.batch([keep, nextHomeGeneration(db)]) : keep)
}

/**
 * Words that nothing has any more go, but for those of the last day (F50-AC310). And a
 * name that has a community otherwise than the community is written is to be written
 * anew (F50-AC306): often a gathering is here before the page of its community.
 */
export async function sweepWords(
  database: D1Database,
  now: number,
): Promise<{ deleted: number; outdated: number }> {
  const db = drizzle(database)
  const unused = or(
    and(
      eq(kept.kind, 'name'),
      sql`${kept.words} NOT IN (
        SELECT ${relatedLinks.title} FROM ${relatedLinks}
        WHERE ${isNotNull(relatedLinks.title)}
        UNION SELECT ${events.name} FROM ${events}
        WHERE ${isNotNull(events.name)}
        UNION SELECT ${communities.name} FROM ${communities}
      )`,
    ),
    and(
      eq(kept.kind, 'text'),
      sql`${kept.words} NOT IN (
        SELECT ${communities.description} FROM ${communities}
      )`,
    ),
  )
  const written = alias(kept, 'community')
  const [gone, unlike] = await db.batch([
    db.delete(kept).where(and(lt(kept.asked_at, now - 24 * 60 * 60), unused)),
    db
      .update(kept)
      .set({ version: '' })
      .where(
        and(
          eq(kept.kind, 'name'),
          ne(kept.version, ''),
          exists(
            db
              .select({ found: sql`1` })
              .from(communities)
              .innerJoin(
                written,
                and(
                  eq(written.words, communities.name),
                  eq(written.kind, 'name'),
                  eq(written.target_lang, kept.target_lang),
                ),
              )
              .where(
                and(
                  isLongEnough,
                  ne(kept.words, communities.name),
                  sql`instr(${kept.words}, ${communities.name}) > 0`,
                  sql`instr(${kept.translated}, ${written.translated}) = 0`,
                ),
              ),
          ),
        ),
      ),
  ])
  return { deleted: gone.meta.changes, outdated: unlike.meta.changes }
}
