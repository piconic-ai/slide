import { routeOf } from '@/zero/shared'

/**
 * The lines of a slide's page that open in place, by the `item` of its address
 * and by the id each has there.
 */
export const OPENING_ITEMS = [
  'title',
  'description',
  'url',
  'colours',
  'links',
  'downloads',
  'delete',
] as const
export type OpeningItem = (typeof OPENING_ITEMS)[number]

/** The line an address asks to have open; none for anything else. */
export const openingItemOf = (value: unknown): OpeningItem | null =>
  OPENING_ITEMS.find((item) => item === value) ?? null

/**
 * The slide's page with one of its lines open and in sight. What is added to
 * the query says how the form that leads there came out.
 */
export const itemPath = (
  deck: string,
  item: OpeningItem,
  query: Readonly<Record<string, string>> = {},
) =>
  routeOf('GET /my/slides/:deck', {
    params: { deck },
    query: { ...query, item },
  }) +
  '#' +
  item
