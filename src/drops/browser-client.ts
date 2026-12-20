import { routeOf } from '@/zero/shared'
import type { SendRequest, SendResult, DropTarget } from './send'
import {
  continueMark,
  freshStash,
  STASH_CONTINUE_KEY,
  STASH_RETURN_PARAM,
  type Stash,
} from './stash'

/** Sends one request to the service, as the flow in drop-core asks. */
export const request = async (
  path: string,
  init: Parameters<SendRequest>[1],
  signal: AbortSignal,
) => {
  const response = await fetch(path, {
    ...init,
    signal,
    body: init.body as BodyInit | undefined,
    credentials: 'same-origin',
  })
  return {
    status: response.status,
    body: await response.json().catch(() => null),
  }
}
export const wait = (milliseconds: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, milliseconds))

// The title names the slide's URL; the service reads its own for display.
const TITLE_SCAN_BYTES = 64 * 1024
export const titleOf = (bytes: Uint8Array) => {
  try {
    const head = new TextDecoder().decode(bytes.subarray(0, TITLE_SCAN_BYTES))
    return new DOMParser().parseFromString(head, 'text/html').title.trim()
  } catch {
    return ''
  }
}

/**
 * Where the author goes once a slide is put: the one place that decides it.
 * It is the author's viewer of the slides, where they check them and press
 * Publish, kept to this origin whatever the answer said. Without a viewer
 * (the author has no handle yet) it is the slide's editing page.
 */
export const getDropDestination = (
  result: Extract<SendResult, { ok: true }>,
  target: DropTarget,
) => {
  // A new version is dropped on the slide's own edit page, which shows it as
  // the version not published yet: the page opens again, and the viewer (of
  // the version readers see) is not where the author looks next.
  if (target.kind === 'version')
    return routeOf('GET /my/slides/:deck', { params: { deck: target.slug } })
  for (const address of [result.viewUrl, result.manageUrl]) {
    // An answer without a viewer (the author has no handle) names none: an
    // empty address would resolve to the page the author is on.
    if (typeof address !== 'string' || address === '') continue
    try {
      const url = new URL(address, location.href)
      if (url.origin === location.origin) return url.href
    } catch {}
  }
  return routeOf('GET /my/slides/:deck', { params: { deck: result.slug } })
}

// A file picked before signing in is kept here, one at a time, until its
// owner comes back signed in. IndexedDB holds the File itself. A browser
// that refuses the storage (some private windows) keeps nothing, and the
// frame then says to sign in first.
const STASH = { database: 'slide-drop', store: 'pending', key: 'drop' }
const stashStore = (mode: IDBTransactionMode) =>
  new Promise<IDBObjectStore>((resolve, reject) => {
    const opening = indexedDB.open(STASH.database, 1)
    opening.onupgradeneeded = () =>
      opening.result.createObjectStore(STASH.store)
    opening.onerror = () => reject(opening.error)
    opening.onsuccess = () => {
      const transaction = opening.result.transaction(STASH.store, mode)
      transaction.oncomplete = () => opening.result.close()
      resolve(transaction.objectStore(STASH.store))
    }
  })
const settled = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
export const stash = {
  /** Read and, when this visit consumes it, remove the same saved record. */
  async read(consume?: () => boolean) {
    try {
      const store = await stashStore('readwrite')
      const record = await settled(store.get(STASH.key))
      const kept = freshStash<File>(record, Date.now())
      if (record !== undefined && (!kept || consume?.()))
        await settled(store.delete(STASH.key))
      return kept
    } catch {
      return null
    }
  },
  async write(record: Stash<File>) {
    await settled((await stashStore('readwrite')).put(record, STASH.key))
  },
  async clear() {
    try {
      await settled((await stashStore('readwrite')).delete(STASH.key))
    } catch {}
  },
}

// Pressing "sign in to continue" leaves a mark in this tab: the attempt of
// the kept file, a token that this one sign-in carries to the service and
// back, and the time. Only a return that comes with the token of its own
// mark, soon enough, receives the file, and the mark is taken away when it
// is read, so it works once. Without it, whoever is signed in when the top
// page opens gets nothing sent in their name. Storage may be blocked; then
// nothing is received by itself.
export const mark = {
  leave(attempt: string, token: string) {
    try {
      sessionStorage.setItem(
        STASH_CONTINUE_KEY,
        continueMark(attempt, token, Date.now()),
      )
    } catch {}
  },
  take() {
    try {
      const left = sessionStorage.getItem(STASH_CONTINUE_KEY)
      sessionStorage.removeItem(STASH_CONTINUE_KEY)
      return left
    } catch {
      return null
    }
  },
}

/** The token the sign-in came back with, taken out of the address. */
export const returned = () => {
  try {
    const url = new URL(location.href)
    const token = url.searchParams.get(STASH_RETURN_PARAM)
    if (token === null) return null
    url.searchParams.delete(STASH_RETURN_PARAM)
    history.replaceState(history.state, '', url)
    return token
  } catch {
    return null
  }
}

/** Asks the service whether the visitor is signed in; null when it did not say. */
export const askSession = async () => {
  try {
    const response = await fetch(routeOf('GET /api/session'), {
      credentials: 'same-origin',
    })
    if (!response.ok) return null
    const session: unknown = await response.json()
    return (
      typeof session === 'object' &&
      session !== null &&
      'signedIn' in session &&
      session.signedIn === true
    )
  } catch {
    return null
  }
}
/**
 * Whether a visitor is signed in; null when the service did not say. The
 * header's script has asked already, and its answer is used; this script
 * asks by itself only on a page without that header.
 */
export const signedIn = async () => {
  const existing = (
    window as Window & { slideSession?: Promise<{ signedIn?: boolean } | null> }
  ).slideSession
  if (!existing) return askSession()
  const session = await existing
  return session === null ? null : session?.signedIn === true
}
