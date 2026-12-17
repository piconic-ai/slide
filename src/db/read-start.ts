import type { OriginKind } from '../alerts/response-log'

/**
 * Where a request's reads of D1 start (F51, docs/dev/f51-global-reading.md).
 * D1 serves reads from a nearby copy only through the Sessions API; a query
 * outside a session goes to the primary.
 */
export type ReadStart =
  /** The binding as is: every query goes to the primary. */
  | { kind: 'primary' }
  /** A session whose first query goes to the primary. */
  | { kind: 'primary_first' }
  /** A session whose first query goes to any copy, the nearest. */
  | { kind: 'nearest' }
  /** A session that reads nothing older than the bookmark. */
  | { kind: 'after'; bookmark: string }

export type ReadFacts = Readonly<{
  origin: OriginKind
  method: string
  /** The deployment origin's owner preview cookie came with the request. */
  previewCookie: boolean
  /** The bookmark left by an earlier write, already parsed. */
  bookmark: string | null
}>

const READING_METHODS = new Set(['GET', 'HEAD'])

const reads = (method: string) => READING_METHODS.has(method.toUpperCase())

/** Where the reads of one request start. */
export function readStartOf(facts: ReadFacts): ReadStart {
  switch (facts.origin) {
    // F51-AC6: the operator pages see the primary, never a copy.
    case 'operator':
      return { kind: 'primary' }
    // F51-AC5: the author's preview of a version uploaded a moment ago.
    // F51-AC2: anything else on a deployment origin is public.
    case 'content':
      return facts.previewCookie ? { kind: 'primary' } : { kind: 'nearest' }
    case 'management':
      // F51-AC3: a write reads what it changes from the primary.
      if (!reads(facts.method)) return { kind: 'primary_first' }
      // F51-AC4, F51-AC1.
      return facts.bookmark
        ? { kind: 'after', bookmark: facts.bookmark }
        : { kind: 'nearest' }
  }
}

/** The argument of `withSession` for a start that opens a session. */
export function sessionConstraintOf(
  start: Exclude<ReadStart, { kind: 'primary' }>,
): string {
  switch (start.kind) {
    case 'primary_first':
      return 'first-primary'
    case 'nearest':
      return 'first-unconstrained'
    case 'after':
      return start.bookmark
  }
}

/**
 * Whether the response keeps the session's bookmark for the browser's next
 * request (F51-AC4): an answer to a write on the management origin.
 */
export const keepsBookmark = (facts: Pick<ReadFacts, 'origin' | 'method'>) =>
  facts.origin === 'management' && !reads(facts.method)

export const BOOKMARK_COOKIE = '__Host-db-bookmark'

/** Long enough to outlast the lag of a copy; then the nearest copy will do. */
export const BOOKMARK_SECONDS = 300

/**
 * A D1 bookmark names a version of the database and nothing about the
 * person (F51-AC9). Anything else in the cookie is ignored.
 */
const BOOKMARK = /^[0-9a-f]{8}-[0-9a-f]{8}-[0-9a-f]{8}-[0-9a-f]{32}$/

export function parseBookmark(value: string | undefined): string | null {
  return value !== undefined && BOOKMARK.test(value) ? value : null
}

/** The `Set-Cookie` value that keeps a bookmark, or null for none. */
export function bookmarkCookieOf(bookmark: string | null): string | null {
  if (parseBookmark(bookmark ?? undefined) === null) return null
  return `${BOOKMARK_COOKIE}=${bookmark}; Max-Age=${BOOKMARK_SECONDS}; Path=/; HttpOnly; Secure; SameSite=Lax`
}
