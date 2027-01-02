// The history entries of the pages that the router moves in: which page stands on
// which entry, and where each was scrolled. See docs/dev/f03-sharing.md, "同じページの
// 戻る・進む" and "スクロールの位置".
import { keptByPage } from './kept-by-page-client'
import { entryOfPage, markedEntry, pageOfEntry } from './router-policy'
import { ROWS_CAME, ROWS_LEAVE } from './slide-rows'
import { keepRows, putRows } from './slide-rows-client'

/**
 * The page on screen leaves its mark on the history entries it stands on.
 * Every page moved in by a link gets a new mark; entries the page adds itself
 * (vertical reading) carry the state over, and with it the mark. The entries
 * outlive the document: a page that is read again keeps the mark it finds, which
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
putRows(shown)
// The lists under a slide come after their page, and go before it does.
document.addEventListener(ROWS_LEAVE, () => keepRows(shown))
document.addEventListener(ROWS_CAME, () => putRows(shown))

/** Whether an entry is one of the page on screen, which the reader stays on. */
export const isOnScreen = (state: unknown = history.state) =>
  entryOfPage(state, shown)

/** Where the pages of this tab were left. */
const places = keptByPage('slide:places')
const keepPlace = (place = window.scrollY) => places.keep(shown, place)
function placeHere() {
  const place = places.of(pageOfEntry(history.state))
  return typeof place === 'number' ? place : 0
}

/**
 * Once the router has moved a page, going back or on in this document is not the
 * browser's to scroll: it would do so at once, while the page that the reader
 * comes from is still on screen. The page that is left together with its document
 * is the browser's again, which does it best when a page is read anew.
 */
const isOurs = () => history.scrollRestoration === 'manual'
const takeOver = () => {
  history.scrollRestoration = 'manual'
}
if (isOurs()) window.scrollTo(0, placeHere())
let isReadAnew = false
/** How the document was left, for when the browser shows it again as it is. */
let leftBehind = { place: 0, wasOurs: false }
window.addEventListener('pagehide', () => {
  keepRows(shown)
  leftBehind = { place: window.scrollY, wasOurs: isOurs() }
  if (!isOurs() || isReadAnew) return
  keepPlace()
  history.scrollRestoration = 'auto'
})
// Safari on a phone puts the page back to its place only once it has drawn it at
// the top, and not at all where the document takes over meanwhile. So it is put
// there at once, before a slide goes back to its cover (open-slide-client.ts).
window.addEventListener('pageshow', ({ persisted }) => {
  if (!persisted) return
  window.scrollTo(0, leftBehind.place)
  if (leftBehind.wasOurs) takeOver()
})
// A phone may drop a page that is out of sight without another word.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'hidden') return
  keepRows(shown)
  if (isOurs()) keepPlace()
})

/** Whether the page asked for is one gone back or on to, and not that of a link. */
let returns = false
export const isReturning = () => returns
/** The reader follows a link, whose entry comes once its page is there. */
export const goOn = () => {
  returns = false
}
/** The reader went back or on: the entry is that of the other page already. */
export const goBack = () => {
  returns = true
  keepPlace()
}

/** Reads the page of this entry anew. The browser knows its place no more. */
export function readAnew() {
  isReadAnew = true
  takeOver()
  location.reload()
}

/** The same for a page that the browser kept, at the place where it was left. */
export function readKeptAnew() {
  keepPlace()
  readAnew()
}

/** Where the page on screen was when the one asked for had come. */
let left = 0
/** Where the page stands that is moved in; null until it is there. */
let place: number | null = null

/** The page asked for has come, and is about to take the place of this one. */
export function expectPage() {
  keepRows(shown)
  left = window.scrollY
  place = null
}

/** The page is there and not drawn yet: it is to be drawn where it will stand. */
export function arrive() {
  if (place !== null) return
  if (returns) {
    place = placeHere()
    markPageOnScreen(pageOfEntry(history.state))
  } else {
    // The entry may be one of a heading within the page, which has no mark yet.
    markPageOnScreen(shown)
    keepPlace(left)
    takeOver()
    place = 0
  }
  window.scrollTo(0, place)
}

/** The page has its entry. The router has just scrolled to the top, as always. */
export function settle() {
  window.scrollTo(0, place ?? 0)
  if (!isOnScreen()) markPageOnScreen()
  putRows(shown)
}
