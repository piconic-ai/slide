import { NOTES_AWAY } from './notes-away'

const CHANGED = 'notes-away-changed'

export function areAway() {
  try {
    return localStorage.getItem(NOTES_AWAY) !== null
  } catch {
    return false
  }
}

type Change = Readonly<{
  isAway: boolean
  /** The reader chose it in the menu, and is to see it at once. */
  isAsked: boolean
}>

/** Puts the notes away on this device, or brings them out again (F48-AC122). */
export function putAway(isAway: boolean, isAsked = false) {
  try {
    if (isAway) localStorage.setItem(NOTES_AWAY, '')
    else localStorage.removeItem(NOTES_AWAY)
  } catch {
    // A browser that keeps nothing: it holds for this page.
  }
  window.dispatchEvent(
    new CustomEvent<Change>(CHANGED, { detail: { isAway, isAsked } }),
  )
}

/** Tells of each change, those of other tabs as well. */
export function watchAway(show: (change: Change) => void) {
  const changed = (event: Event) => show((event as CustomEvent<Change>).detail)
  const elsewhere = ({ key, newValue }: StorageEvent) => {
    if (key === NOTES_AWAY) show({ isAway: newValue !== null, isAsked: true })
  }
  window.addEventListener(CHANGED, changed)
  window.addEventListener('storage', elsewhere)
  return () => {
    window.removeEventListener(CHANGED, changed)
    window.removeEventListener('storage', elsewhere)
  }
}
