import { NOTES_AWAY } from './notes-away'

const CHANGED = 'notes-away-changed'

export function areAway() {
  try {
    return localStorage.getItem(NOTES_AWAY) !== null
  } catch {
    return false
  }
}

/** Puts the notes away on this device, or brings them out again (F48-AC122). */
export function putAway(isAway: boolean) {
  try {
    if (isAway) localStorage.setItem(NOTES_AWAY, '')
    else localStorage.removeItem(NOTES_AWAY)
  } catch {
    // A browser that keeps nothing: it holds for this page.
  }
  window.dispatchEvent(new CustomEvent<boolean>(CHANGED, { detail: isAway }))
}

/** Tells of each change, those of other tabs as well. */
export function watchAway(show: (isAway: boolean) => void) {
  const changed = (event: Event) => show((event as CustomEvent<boolean>).detail)
  const elsewhere = ({ key, newValue }: StorageEvent) => {
    if (key === NOTES_AWAY) show(newValue !== null)
  }
  window.addEventListener(CHANGED, changed)
  window.addEventListener('storage', elsewhere)
  return () => {
    window.removeEventListener(CHANGED, changed)
    window.removeEventListener('storage', elsewhere)
  }
}
