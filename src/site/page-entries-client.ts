// The history entries of the pages that the router moves in: which page stands on
// which entry, and where each was scrolled. See docs/dev/f03-sharing.md, "同じページの
// 戻る・進む" and "スクロールの位置".
import {
  entryOfPage,
  markedEntry,
  pageOfEntry,
  placedEntry,
  placeOfEntry,
} from './router-policy'

/**
 * The page on screen leaves its mark on the history entries it stands on.
 * Every page moved in gets a new mark; entries the page adds itself
 * (vertical reading) carry the state over, and with it the mark. The entries
 * outlive the document: a page that is read anew keeps the mark it finds, which
 * its other entries have too, and a new mark says of which document it is, not to
 * be taken for one that another document left.
 */
const thisDocument = Math.random().toString(36).slice(2)
let moves = 0
let shown = ''
const markPageOnScreen = (mark = `${thisDocument}.${(moves += 1)}`) => {
  shown = mark
  try {
    history.replaceState(markedEntry(history.state, shown), '')
  } catch {
    // Unmarked, going back to the entry loads the page again, as before.
  }
}
markPageOnScreen(pageOfEntry(history.state))

/**
 * Whether the entry of this moment is of the page on screen. It is so while the
 * page of a link is asked for, whose entry comes last. Going back or on, the entry
 * is that of the page asked for already.
 */
export const isOnScreen = (state: unknown = history.state) =>
  entryOfPage(state, shown)

/**
 * A page that another is moved in for leaves its place with its entry, and has
 * the browser scroll nothing when the reader comes back to it: the browser would
 * do so at once, while the page they come from is still on screen. While a page is
 * on screen its entry is the browser's to scroll, which does it best when the page
 * is read anew.
 */
const leave = (place: number) => {
  try {
    history.replaceState(placedEntry(history.state, place), '')
    history.scrollRestoration = 'manual'
  } catch {
    // A browser may limit how often: the page then comes back at the top.
  }
}
/** Where pages were when the reader went back or on from them, by their marks. */
const places = new Map<string | undefined, number>()
const placeHere = () => {
  const { state } = history
  return places.get(pageOfEntry(state)) ?? placeOfEntry(state)
}
const leaveToBrowser = () => {
  history.scrollRestoration = 'auto'
}
if (history.scrollRestoration === 'manual') {
  window.scrollTo(0, placeHere())
  // Chromium goes to a place of its own right after the load event, if it may.
  if (document.readyState === 'complete') leaveToBrowser()
  else
    window.addEventListener('load', () => setTimeout(leaveToBrowser), {
      once: true,
    })
}

/** The reader went back or on, to another page than the one on screen. */
export const leaveBehind = () => places.set(shown, window.scrollY)

/** Reads the page of this entry anew, which stands where it was left. */
export function readAnew() {
  leave(placeHere())
  location.reload()
}

/** Where the page on screen was when the one asked for had come. */
let left = 0
/** Where the page stands that is moved in; null until it is there. */
let place: number | null = null

/** The page asked for has come, and is about to take the place of this one. */
export function expectPage() {
  left = window.scrollY
  place = null
}

/** The page is there and not drawn yet: it is to be drawn where it will stand. */
export function arrive() {
  if (place !== null) return
  if (isOnScreen()) {
    leave(left)
    place = 0
  } else {
    place = placeHere()
    markPageOnScreen()
  }
  window.scrollTo(0, place)
}

/** The page has its entry. The router has just scrolled to the top, as always. */
export function settle() {
  window.scrollTo(0, place ?? 0)
  leaveToBrowser()
  if (!isOnScreen()) markPageOnScreen()
}
