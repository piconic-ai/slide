// A page that the browser kept, and shows again as its reader left it.
import { routeOf } from '@/zero/shared'

/** Changes with all that this browser asks for that lists of slides may show. */
const WROTE = 'slide:wrote'
function lastWrite(host: Window) {
  try {
    return host.localStorage.getItem(WROTE)
  } catch {
    return null
  }
}

/** Has the lists that the browser kept until now read anew (F53-AC14). */
export function noteWrite(host: Window) {
  try {
    host.localStorage.setItem(WROTE, crypto.randomUUID())
  } catch {
    // Kept pages stay as they are where the service can leave nothing.
  }
}

/** Following changes no list of slides, and a sign-in is told by the account. */
const LISTS_STAY = [
  routeOf('POST /follows'),
  routeOf('POST /communities/follows'),
  routeOf('POST /auth/logout'),
]
const changesLists = (path: string) =>
  !LISTS_STAY.some((own) => path === own || path.startsWith(`${own}/`))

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
export function mountKeptPage(
  host: Window & { slideSession?: Promise<unknown> },
  readAnew: () => void,
) {
  let readAfter = lastWrite(host)
  let mayBeKept = true
  let isConcealed = false
  host.document.addEventListener(
    'submit',
    ({ target }) => {
      if (!(target instanceof HTMLFormElement) || target.method !== 'post')
        return
      if (changesLists(new URL(target.action).pathname)) noteWrite(host)
    },
    true,
  )
  // A page is nobody's own where the service told this very document that nobody is
  // signed in. What it told the browser before may be older than a sign-in.
  let isNobodys = false
  const hear = async (answer?: Promise<unknown>) => {
    const view = (await answer) as { signedIn?: unknown } | null | undefined
    isNobodys = view?.signedIn === false
  }
  void hear(host.slideSession)
  host.addEventListener('slide-session-read', (event) => {
    void hear((event as CustomEvent<Promise<unknown>>).detail)
  })
  host.addEventListener('pagehide', ({ persisted }) => {
    if (!persisted || mayBeKept || isNobodys) return
    isConcealed = true
    conceal(host)
  })
  host.addEventListener('pageshow', ({ persisted }) => {
    if (!persisted) return
    if (!isConcealed && lastWrite(host) === readAfter) return
    conceal(host)
    readAnew()
  })
  return {
    /** Another page has taken the place of the one before, in the same document. */
    moved(next: Readonly<{ mayBeKept: boolean }>) {
      readAfter = lastWrite(host)
      mayBeKept = next.mayBeKept
    },
  }
}
