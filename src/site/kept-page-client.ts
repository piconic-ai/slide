// A page that the browser kept, and shows again as its reader left it.
import { routeOf } from '@/zero/shared'

/** Each changes with what this browser asks for: all that lists of slides show, */
const WROTE = 'slide:wrote'
/** and whom its reader follows, which only the pages of people show. */
const FOLLOWED = 'slide:followed'

function note(host: Window, key: string) {
  try {
    host.localStorage.setItem(key, crypto.randomUUID())
  } catch {
    // Every kept page is read anew where the service can leave nothing. So what was
    // left before goes too, where there is no room for the next.
    try {
      host.localStorage.removeItem(key)
    } catch {}
  }
}
/** Has the pages that the browser kept until now read anew (F53-AC14). */
export const noteWrite = (host: Window) => note(host, WROTE)
/** The same for the pages of people. No list of slides changes. */
export const noteFollow = (host: Window) => note(host, FOLLOWED)

const isOfPeople = (path: string) =>
  path.startsWith('/@') || path === routeOf('GET /communities')

/** What was changed last that a page shows; null where the browser does not tell. */
export function lastChange(host: Window, path = host.location.pathname) {
  try {
    const marks = (isOfPeople(path) ? [WROTE, FOLLOWED] : [WROTE]).map(
      (key) => {
        if (host.localStorage.getItem(key) === null) note(host, key)
        return host.localStorage.getItem(key)
      },
    )
    return marks.includes(null) ? null : marks.join()
  } catch {
    return null
  }
}

/** Leaves nothing of the page to be seen until it is read anew. */
export function conceal({ document }: Pick<Window, 'document'>) {
  document.documentElement.style.visibility = 'hidden'
}

/**
 * Has a kept page read anew where it is not to be seen as it was left: after its
 * reader changed something that it may show (F53-AC14), and where the document was
 * read as a list, which may be kept, but shows a page now that may not (F53-AC15).
 * What was signed in and out since is told by the account (account-menu-client.ts).
 */
export function mountKeptPage(host: Window, readAnew: () => void) {
  let page = { mayBeKept: true, readAfter: lastChange(host) }
  let isConcealed = false
  host.document.addEventListener(
    'submit',
    ({ target }) => {
      if (!(target instanceof HTMLFormElement) || target.method !== 'post')
        return
      // Its `action` is a field of the form where one is called so, as in all that
      // publish slides or take them back.
      const address = target.getAttribute('action') ?? ''
      const { pathname } = new URL(address, host.document.baseURI)
      if (pathname !== routeOf('POST /auth/logout')) noteWrite(host)
    },
    true,
  )
  host.addEventListener('pagehide', ({ persisted }) => {
    if (!persisted || page.mayBeKept) return
    isConcealed = true
    conceal(host)
  })
  host.addEventListener('pageshow', ({ persisted }) => {
    if (!persisted) return
    const last = lastChange(host)
    if (!isConcealed && last !== null && last === page.readAfter) return
    conceal(host)
    readAnew()
  })
  return {
    /** Another page has taken the place of the one before, in the same document. */
    moved(
      next: Readonly<{ mayBeKept: boolean; readAfter: string | null }>,
    ): void {
      page = next
    },
  }
}
