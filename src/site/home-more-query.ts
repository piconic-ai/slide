import { z } from 'zod'
import { deckSlugSchema } from '../decks/deck-id'
import { handleSchema } from '../share/handle'
import { HOME_MORE_STEP, type DeckAfter } from './home-more'
import { isLang, type Lang } from './i18n'
import type { GatheringAfter } from './home-posters'

/**
 * The most cards a list of the top page may ask for at once: a press of
 * "show more" asks for its step and one more (src/site/home-more.ts).
 */
export const HOME_MORE_LIMIT = HOME_MORE_STEP + 1

/** A query's values as Hono reads them: one string or none per name. */
export type QueryValues = Readonly<Record<string, string | undefined>>

/** Digits only: `Number` would read '', ' ', '0x10' and '1e3' as numbers. */
const digits = z
  .string()
  .regex(/^\d+$/)
  .transform(Number)
  .pipe(z.number().int().max(Number.MAX_SAFE_INTEGER))
const limitSchema = digits.pipe(z.number().int().min(1).max(HOME_MORE_LIMIT))
const atSchema = digits

/** One page of a list: how many to read, and after which card. */
export type ListPage<After> = Readonly<{
  limit: number
  after: After | null
}>

/**
 * The limit the query names, or the list's own when it names none. Null
 * for a limit that is not a whole number from 1 to HOME_MORE_LIMIT.
 */
const limitOf = (raw: string | undefined, fallback: number): number | null => {
  if (raw === undefined) return fallback
  const parsed = limitSchema.safeParse(raw)
  return parsed.success ? parsed.data : null
}

/**
 * Reads a page from the query: every key of `after` or none of them. Null
 * when the query is malformed, which the route answers with 400.
 */
const pageOf = <After>(
  query: QueryValues,
  names: readonly string[],
  schema: z.ZodType<After>,
  fallback: number,
): ListPage<After> | null => {
  const limit = limitOf(query.limit, fallback)
  if (limit === null) return null
  const given = names.filter((name) => query[name] !== undefined)
  if (given.length === 0) return { limit, after: null }
  if (given.length !== names.length) return null
  const parsed = schema.safeParse(
    Object.fromEntries(names.map((name) => [name, query[name]])),
  )
  return parsed.success ? { limit, after: parsed.data } : null
}

const deckAfterSchema: z.ZodType<DeckAfter> = z.object({
  at: atSchema,
  handle: handleSchema,
  slug: deckSlugSchema,
})

const gatheringAfterSchema: z.ZodType<GatheringAfter> = z.object({
  at: atSchema,
  key: z.string().min(1).max(8192),
})

/** Where the next posters begin: `?at=&key=`; null for anything else. */
export const parsePosterPage = (query: QueryValues): GatheringAfter | null =>
  gatheringAfterSchema.safeParse(query).data ?? null

/** A page of a list of slides: `?at=&handle=&slug=&limit=`. */
export const parseDeckPage = (
  query: QueryValues,
  fallback: number,
): ListPage<DeckAfter> | null =>
  pageOf(query, ['at', 'handle', 'slug'], deckAfterSchema, fallback)

/**
 * The language that the titles of the slides are wanted in as well (F53-AC18):
 * `?titles=`. `lang` would be the reader's choice of a language for every page.
 */
export const titlesLang = ({ titles }: QueryValues): Lang | null =>
  isLang(titles) ? titles : null
