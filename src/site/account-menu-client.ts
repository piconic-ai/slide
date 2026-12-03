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
  if (path === '/') return '/login?to=top'
  if (path === '/settings') return '/login?to=settings'
  if (path === '/my/communities' || path.startsWith('/@'))
    return '/login?to=' + encodeURIComponent(path)
  return '/login'
}
type Host = Window & { slideSession?: Promise<unknown> }
export function mountAccountMenu(
  host: Host,
  read: () => Promise<unknown>,
  show: (view: SessionView) => void,
) {
  let signingOut = false
  let generation = 0
  let disposed = false
  let drawn: SessionView | undefined
  function draw(view: SessionView) {
    if (JSON.stringify(view) === JSON.stringify(drawn)) return
    drawn = view
    show(view)
  }
  function forget() {
    try {
      host.localStorage.removeItem(SESSION_HINT_KEY)
    } catch {}
  }
  try {
    const kept = host.localStorage.getItem(SESSION_HINT_KEY)
    if (kept) draw(accountView(JSON.parse(kept)))
  } catch {}
  function invalidate() {
    generation++
    host.slideSession = Promise.resolve(null)
  }
  function refresh() {
    const current = generation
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
      draw(view)
      try {
        host.localStorage.setItem(SESSION_HINT_KEY, JSON.stringify(view))
      } catch {}
    })
  }
  refresh()
  async function signOut(form: HTMLFormElement) {
    if (signingOut) return
    signingOut = true
    invalidate()
    try {
      // The form's normal 303 must not be followed by a background fetch.
      const response = await host.fetch(form.action, {
        method: 'POST',
        credentials: 'same-origin',
        redirect: 'manual',
        body: new URLSearchParams(),
      })
      if (!response.ok && response.type !== 'opaqueredirect')
        throw new Error('Sign-out refused')
      forget()
      if (!disposed) host.location.reload()
    } catch {
      signingOut = false
      if (!disposed) refresh()
    }
  }
  function submit(event: SubmitEvent) {
    const form = event.target
    if (!(form instanceof HTMLFormElement)) return
    const action = form.getAttribute('action')
    if (action === '/account/delete') {
      invalidate()
      forget()
    }
    if (action === '/auth/logout') {
      event.preventDefault()
      void signOut(form)
    }
  }
  host.document.addEventListener('submit', submit)
  return () => {
    disposed = true
    host.document.removeEventListener('submit', submit)
  }
}
