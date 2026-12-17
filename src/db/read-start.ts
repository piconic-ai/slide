import type { OriginKind } from '../alerts/response-log'
import { FILES_PATH } from '../mcp/file-url'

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
  /** The path of the request URL. */
  path: string
  /** An `Authorization` header came: an agent or a tool, not a browser. */
  authorization: boolean
  /** The person's sign-in cookie came with the request. */
  signedIn: boolean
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
      // F51-AC11: an agent or a tool keeps no cookie, so it could not read
      // its own write of a moment ago from a copy.
      if (facts.authorization || isAgentFile(facts.path))
        return { kind: 'primary_first' }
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

/** A file an agent fetches by the address a tool gave it (F35). */
const isAgentFile = (path: string) => path.startsWith(`${FILES_PATH}/`)

/**
 * Whether the response keeps the session's bookmark for the browser's next
 * request (F51-AC4): the request wrote, on the management origin, for a
 * person who is signed in or signs in with this answer. Opening the
 * notifications marks them read, so a page can write too. Nobody else gets
 * the cookie: asking for a sign-in code answers every address alike
 * (F42-AC14), and a bookmark would tell how much was written.
 */
export const keepsBookmark = (
  facts: Pick<ReadFacts, 'origin' | 'signedIn'>,
  outcome: Readonly<{ wrote: boolean; signsIn: boolean }>,
) =>
  facts.origin === 'management' &&
  outcome.wrote &&
  (facts.signedIn || outcome.signsIn)

/** Whether a statement only reads, so a session may send it to a copy. */
export const onlyReads = (query: string) => /^\s*(select|with)\b/i.test(query)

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
