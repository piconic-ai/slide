import { onlyReads, sessionConstraintOf, type ReadStart } from './read-start'

export type ReadSession = Readonly<{
  /** The database every route of the request reads and writes through. */
  database: D1Database
  /** The latest version the session has seen, or null when it opened none. */
  bookmark: () => string | null
  /** Whether a statement that writes was prepared through the session. */
  wrote: () => boolean
}>

/**
 * Opens the request's reads where `start` says (F51). The session is handed
 * to the routes as a `D1Database`, so no store has to change: they call only
 * `prepare` and `batch`, which the session has. A session has no `exec` or
 * `dump`; those refuse here rather than slip past the session to the primary.
 * The session opens at the first query, so a request that never reads D1
 * (a page held for maintenance) never touches it.
 */
export function openReadSession(
  database: D1Database,
  start: ReadStart,
): ReadSession {
  if (start.kind === 'primary')
    return { database, bookmark: () => null, wrote: () => false }
  let session: D1DatabaseSession | null = null
  const opened = () =>
    (session ??= database.withSession(sessionConstraintOf(start)))
  let wrote = false
  const refuse = (name: string) =>
    Promise.reject(new Error(`D1 ${name} is not available in a read session`))
  const reading: D1Database = {
    prepare: (query) => {
      if (!onlyReads(query)) wrote = true
      return opened().prepare(query)
    },
    batch: (statements) => opened().batch(statements),
    exec: () => refuse('exec'),
    dump: () => refuse('dump'),
    withSession: (constraint) => database.withSession(constraint),
  }
  return {
    database: reading,
    bookmark: () => bookmarkOf(session),
    wrote: () => wrote,
  }
}

/** A stand-in database of a test may return itself as its session. */
const bookmarkOf = (session: D1DatabaseSession | null) =>
  session && typeof session.getBookmark === 'function'
    ? session.getBookmark()
    : null
