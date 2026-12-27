import { routeOf } from '@/zero/shared'
import { searchedWords } from '../sticky-notes/search'

/** What the page can be narrowed to, in the order of the row (F54-AC8). */
export const KINDS = [
  'all',
  'notes',
  'marked',
  'slides',
  'articles',
  'follows',
] as const
export type Kind = (typeof KINDS)[number]

/** How many days come at once (F54-AC13). */
export const DAYS_STEP = 10
/** The most days that an address asks for. */
export const DAYS_KEPT = 1000

export type ActivityQuery = Readonly<{
  kind: Kind
  words: string
  /** How many days: as many times ten as were asked for. */
  days: number
}>

export function parseActivityQuery(
  raw: Readonly<{ kind?: string; q?: string; days?: string }>,
): ActivityQuery {
  const days = /^\d{1,4}$/.test(raw.days ?? '') ? Number(raw.days) : 0
  return {
    kind: KINDS.find((kind) => kind === raw.kind) ?? 'all',
    words: searchedWords(raw.q),
    days: Math.min(
      Math.max(Math.ceil(days / DAYS_STEP), 1) * DAYS_STEP,
      DAYS_KEPT,
    ),
  }
}

/** What an address says of a query: nothing of what goes without saying. */
export const queryFields = ({ kind, words, days }: ActivityQuery) => ({
  ...(kind !== 'all' && { kind }),
  ...(words && { q: words }),
  ...(days > DAYS_STEP && { days: String(days) }),
})

export const activityPath = (query: ActivityQuery) =>
  routeOf('GET /my/activity', { query: queryFields(query) })
