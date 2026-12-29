import type { KEY_MESSAGE, SHOWN_MESSAGE } from '../pages/script'
import type { OPENED_SLIDE } from './opened-slide'
import {
  BEAT,
  CLICK,
  HOLD,
  LATE,
  LIGHT,
  LONGEST,
  OPENING,
  type Opening,
  REST,
  WORD,
} from './slide-opening'
import type { HOLD_ATTRIBUTE } from './viewer-translation-hold'

const KEY: typeof OPENED_SLIDE = 'opened-slide'
const SHOWN: typeof SHOWN_MESSAGE = 'slide:shown'
const PRESSED: typeof KEY_MESSAGE = 'slide:key'
const WAITS: typeof HOLD_ATTRIBUTE = 'data-translation-hold'

/** What an author alone may see is sent for by a form, and the frame begins empty. */
function isEmpty(frame: HTMLIFrameElement) {
  try {
    return frame.contentWindow?.location.href === 'about:blank'
  } catch {
    // It is of another origin by now.
    return false
  }
}

/** The cover of a list is on its way here instead (opened-slide-client.ts, F53-AC4). */
function fromList() {
  try {
    const prefix = `{"path":${JSON.stringify(location.pathname)},`
    return sessionStorage.getItem(KEY)?.startsWith(prefix)
  } catch {
    return false
  }
}

/**
 * The slides are lit between the discs of the logo, which are those of their page
 * (F03-AC286). It is a part of the script that the page waits for (slides-first-client.ts),
 * so that nothing is drawn before it: from what another script reads too it takes types
 * alone. Where that does not come, all is there from the start.
 */
export function openSlides() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const navigation = performance.getEntriesByType('navigation')[0] as
    | PerformanceNavigationTiming
    | undefined
  if (navigation?.type === 'back_forward' || fromList()) return

  const root = document.documentElement
  const mark = (state: Opening) => root.setAttribute(OPENING, state)
  mark('blank')
  const going = new AbortController()
  const { signal } = going
  const end = () => {
    going.abort()
    root.removeAttribute(OPENING)
  }
  /** Does it by then, unless it is all over. */
  const after = (ms: number, act: () => void) => {
    const timer = setTimeout(act, ms)
    signal.addEventListener('abort', () => clearTimeout(timer))
  }
  const frame = () => document.querySelector<HTMLIFrameElement>('.stage iframe')
  let isHeld = false
  let isDrawn = false
  let isDue = false
  let isLit = false
  let doTell = false

  /** Slides that wait for their translation are not seen before they have it. */
  const isThere = () => isDrawn && !frame()?.hasAttribute(WAITS)

  function light() {
    if (isLit || !isHeld || !(isThere() || isDue)) return
    isLit = true
    if (root.getAttribute(OPENING) === 'named') mark('whole')
    else {
      mark('lit')
      after(BEAT + LIGHT, () => mark('whole'))
    }
    after(BEAT + LIGHT + REST + 20, end)
  }

  function drawn() {
    isDrawn = true
    light()
  }

  const translated = new MutationObserver(light)
  translated.observe(document, { subtree: true, attributeFilter: [WAITS] })
  signal.addEventListener('abort', () => translated.disconnect())
  window.addEventListener(
    'message',
    ({ source, data }) => {
      if (!source || source !== frame()?.contentWindow) return
      const type = String(data?.type)
      doTell ||= type.startsWith('slide:')
      if (type === SHOWN) drawn()
      if (type === PRESSED) end()
    },
    { signal },
  )
  // Slides that have the script of the service tell when they have drawn something, which
  // may be long after this. Of others there is no better sign.
  const loaded = () => {
    if (!doTell) drawn()
  }
  document.addEventListener(
    'load',
    ({ target }) => {
      if (target && target === frame() && !isEmpty(frame()!))
        after(WORD, loaded)
    },
    { capture: true, signal },
  )
  // Whoever is at it already has all of it at once. But a press is not for what comes with
  // it: a touch looks for what is under it only once the finger has gone.
  const pressed = () => after(CLICK, end)
  window.addEventListener('pointerup', pressed, { capture: true, signal })
  window.addEventListener('pointercancel', end, { capture: true, signal })
  window.addEventListener('keydown', end, { capture: true, signal })
  // One on the blank slide leaves the slides the keyboard, as one on themselves would.
  document.addEventListener(
    'mousedown',
    (event) => {
      if ((event.target as Element).matches('.stage')) event.preventDefault()
    },
    { signal },
  )
  // Nor does it go on where it was when somebody comes back.
  window.addEventListener('pagehide', end, { signal })

  function firstPicture() {
    if (signal.aborted) return
    after(HOLD, () => {
      isHeld = true
      // A cover, or whatever else is in their place, needs no word of theirs.
      if (!frame()) isDrawn = true
      light()
    })
    after(LATE, () => {
      if (!isLit) mark('named')
    })
    after(LONGEST, () => {
      isDue = true
      light()
    })
  }

  function findStage() {
    if (signal.aborted) return
    const stage = document.querySelector('.slide-page > .stage')
    requestAnimationFrame(stage ? firstPicture : findStage)
  }
  requestAnimationFrame(findStage)
}
