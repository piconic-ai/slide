import type { SESSION_HINT_KEY } from './account-menu-client'
import type { SessionView } from './session-view'

export const HINT: typeof SESSION_HINT_KEY = 'slide:session'
type Told = SessionView | null
type Host = Window & { slideSession?: Promise<Told> }

/**
 * Who is signed in, once the service has told this page (account-menu-client.ts), and
 * null where it does not say. What the browser remembers of it may be of somebody else.
 */
export function toldSession(): Promise<Told> {
  const { slideSession } = window as Host
  if (slideSession) return slideSession
  return new Promise((resolve) =>
    window.addEventListener(
      'slide-session-read',
      (event) => resolve((event as CustomEvent<Promise<Told>>).detail),
      { once: true },
    ),
  )
}

/** Who the browser remembers to be signed in, which may be over, or somebody else. */
export function hintedLogin() {
  try {
    const hint = JSON.parse(localStorage.getItem(HINT) ?? 'null')
    return hint?.signedIn === true ? String(hint.login) : null
  } catch {
    return null
  }
}
