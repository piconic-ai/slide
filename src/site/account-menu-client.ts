import { routeOf } from '@/zero/shared'
import { mayBeKept } from './kept-lists'
import { conceal } from './kept-page-client'
import { forgetNoted } from './noted-slides-client'
import { forgetDrafts } from '../sticky-notes/note-draft-client'
import type { SessionView } from './session-view'

export const SESSION_HINT_KEY = 'slide:session'
const signedOut = { signedIn: false } as const
const handlePattern = /^[a-z0-9][a-z0-9-]{0,38}$/

/** A stored hint can predate the handle, picture and unread fields. */
export function accountView(value: unknown): SessionView {
  if (
    !value ||
    typeof value !== 'object' ||
    !('signedIn' in value) ||
    value.signedIn !== true ||
    !('login' in value) ||
    typeof value.login !== 'string' ||
    !value.login
  )
    return signedOut
  const handle =
    'handle' in value &&
    typeof value.handle === 'string' &&
    handlePattern.test(value.handle)
      ? value.handle
      : null
  const avatarUrl =
    'avatarUrl' in value &&
    typeof value.avatarUrl === 'string' &&
    /^\/(?![/\\])[^\\]*$/.test(value.avatarUrl)
      ? value.avatarUrl
      : null
  const unread =
    'unread' in value &&
    typeof value.unread === 'number' &&
    Number.isSafeInteger(value.unread) &&
    value.unread > 0
      ? value.unread
      : 0
  return { signedIn: true, login: value.login, handle, avatarUrl, unread }
}
export function accountLoginPath(path: string) {
  if (path === routeOf('GET /'))
    return routeOf('GET /login', { query: { to: 'top' } })
  if (path === routeOf('GET /upload'))
    return routeOf('GET /login', { query: { to: 'upload' } })
  if (path === routeOf('GET /settings'))
    return routeOf('GET /login', { query: { to: 'settings' } })
  if (
    path === routeOf('GET /my/activity') ||
    path === routeOf('GET /my/communities') ||
    path.startsWith(routeOf('GET /settings') + '/') ||
    path.startsWith('/@')
  )
    return routeOf('GET /login', { query: { to: path } })
  return routeOf('GET /login')
}
/**
 * The account that a page of the service read last in this browser, null when it was
 * signed out since, and undefined where the browser tells nothing.
 */
export function knownAccount(host?: Window) {
  try {
    const kept = (host ?? window).localStorage.getItem(SESSION_HINT_KEY)
    return kept ? accountView(JSON.parse(kept)) : null
  } catch {
    return undefined
  }
}
/**
 * A picture that did not come is not asked for by the next page either, before the
 * service has told it who is signed in (F28-AC130).
 */
export function forgetFace(path: string | null, host?: Window) {
  const account = knownAccount(host)
  if (!path || !account?.signedIn || account.avatarUrl !== path) return
  const kept = JSON.stringify({ ...account, avatarUrl: null })
  try {
    ;(host ?? window).localStorage.setItem(SESSION_HINT_KEY, kept)
  } catch {
    // It is asked for once more.
  }
}
/**
 * Asks the service who is signed in, by a request of its own each time. For a
 * list it says that nothing is to be written down (unkept-middleware.ts).
 */
export async function readSession(path: string): Promise<unknown> {
  const response = await fetch(routeOf('GET /api/session'), {
    credentials: 'same-origin',
    ...(mayBeKept(path) && {
      cache: 'no-store',
      headers: { 'Cache-Control': 'no-store' },
    }),
  })
  if (!response.ok) throw new Error(`The session answered ${response.status}`)
  return response.json()
}
const whose = (view: SessionView | null | undefined) =>
  view?.signedIn ? view.login : null
type Host = Window & { slideSession?: Promise<unknown> }
export function mountAccountMenu(
  host: Host,
  read: () => Promise<unknown>,
  show: (view: SessionView) => void,
  endSession: () => Promise<unknown>,
) {
  let signingOut = false
  let generation = 0
  let disposed = false
  let drawn: SessionView | undefined
  /** Whose the page is, as far as anything told: what is drawn may be a guess. */
  let told: SessionView | undefined
  function draw(view: SessionView) {
    if (JSON.stringify(view) === JSON.stringify(drawn)) return
    drawn = view
    show(view)
  }
  /** What was told of the reader does not count any more. */
  function forget() {
    try {
      host.localStorage.removeItem(SESSION_HINT_KEY)
    } catch {}
    forgetNoted()
  }
  /** They are gone for good, and so is what they had written (F48-AC111). */
  function leave() {
    forget()
    forgetDrafts()
  }
  const hint = knownAccount(host)
  if (hint) draw((told = hint))
  function invalidate() {
    generation++
    host.slideSession = Promise.resolve(null)
  }
  /**
   * Asks the service whose the page is; null where it does not say. What it was
   * asked before does not count any more.
   */
  function refresh() {
    const current = ++generation
    const answer = read()
      .then((value) =>
        current === generation && !disposed ? accountView(value) : null,
      )
      .catch(() => null)
    host.slideSession = answer
    host.dispatchEvent(
      new CustomEvent('slide-session-read', { detail: answer }),
    )
    void answer.then((view) => {
      if (disposed || current !== generation) return
      if (!view) {
        if (!drawn) draw(signedOut)
        return
      }
      draw((told = view))
      if (view.signedIn) forgetDrafts(view.login)
      else forgetNoted()
      try {
        host.localStorage.setItem(SESSION_HINT_KEY, JSON.stringify(view))
      } catch {}
    })
    return answer
  }
  void refresh()
  async function signOut() {
    if (signingOut) return
    signingOut = true
    invalidate()
    try {
      // Resolves only after the server has ended the session; a refusal or a
      // network error rejects.
      await endSession()
      leave()
      if (!disposed) host.location.assign(routeOf('GET /'))
    } catch {
      signingOut = false
      if (!disposed) void refresh()
    }
  }
  function submit(event: SubmitEvent) {
    const form = event.target
    if (!(form instanceof HTMLFormElement)) return
    const action = form.getAttribute('action')
    // Another reader comes out of these forms, or none: what was told is over.
    if (action === routeOf('POST /account/delete')) {
      invalidate()
      leave()
    }
    // It may be the same one, whose session had ended as they wrote.
    if (action === routeOf('POST /login/code')) {
      invalidate()
      forget()
    }
    if (action === routeOf('POST /auth/logout')) {
      event.preventDefault()
      void signOut()
    }
  }
  // A page that the browser kept may be from before the reader signed in or out,
  // here or, as only the service can tell, from another device. One that was left
  // before the service told whose it was may be anybody's (F53-AC13).
  async function restored(event: PageTransitionEvent) {
    if (!event.persisted) return
    const then = told
    const isOthers = (view: SessionView | null | undefined) =>
      then === undefined || whose(view) !== whose(then)
    const readAnew = () => {
      conceal(host)
      host.location.reload()
    }
    const last = knownAccount(host)
    if (last !== undefined && isOthers(last)) return readAnew()
    const now = await refresh()
    if (now && isOthers(now)) readAnew()
  }
  host.document.addEventListener('submit', submit)
  host.addEventListener('pageshow', restored)
  return () => {
    disposed = true
    host.document.removeEventListener('submit', submit)
    host.removeEventListener('pageshow', restored)
  }
}
