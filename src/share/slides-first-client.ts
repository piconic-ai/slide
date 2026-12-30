import type { TO_NOTES } from '../sticky-notes/notes-tab'
import { showFirstPicture } from './first-picture-client'
import type { SLIDES_FIRST } from './slides-first'

/**
 * Leaves the window to the slides until their reader reads on (F03-AC285). The page waits
 * for this script (slides-first-page.tsx), so it is one of its own and as small as it can
 * be. From what another script reads too it takes types alone, or the build would have it
 * load another file. Where it does not come, everything is seen from the start.
 */
const MARK: typeof SLIDES_FIRST = 'data-slides-first'
const NOTES: typeof TO_NOTES = '#notes'
const UNDER = '.notes-tabs, .slide-about, .slide-lists, .site-footer'
const THRESHOLD = 8

showFirstPicture()
if (location.hash !== NOTES) {
  const root = document.documentElement
  root.setAttribute(MARK, '')
  const listening = new AbortController()
  const { signal } = listening
  const readOn = () => {
    root.removeAttribute(MARK)
    listening.abort()
  }
  // However little there is on it, the page can be moved so far (slide-page-style.ts).
  window.addEventListener(
    'scroll',
    () => {
      if (window.scrollY > THRESHOLD) readOn()
    },
    { passive: true, signal },
  )
  // Whoever goes there with the keys sees where they are. Of a frame, such as a post of
  // X, the page only hears that the focus has left it, and Firefox tells where to later.
  const goThere = () => {
    if (document.activeElement?.closest(UNDER)) readOn()
  }
  document.addEventListener('focusin', goThere, { signal })
  window.addEventListener('blur', () => setTimeout(goThere), { signal })
}
