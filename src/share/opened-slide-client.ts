import { pixelsOf } from './opened-picture-read'
import type { PAGE_MESSAGE, SHOWN_MESSAGE } from '../pages/script'
import type { TRANSLATED_MESSAGE } from '../pages/translation'
import type { NOTES_AWAY } from '../sticky-notes/notes-away'
import type { NOTES_TAB, TO_NOTES } from '../sticky-notes/notes-tab'
import type {
  FACE_SIDE,
  OPENED_SLIDE,
  OpenedSlide,
  PICTURE_HEIGHT,
  PICTURE_WIDTH,
} from './opened-slide'
import type {
  FADE_MS,
  FIRST_PICTURE,
  GOING,
  WORDS_KEPT,
  WORDS_MS,
} from './slides-first'
import type { READING_TRANSLATION_STATE_EVENT } from './viewer-translation-events'

/**
 * Shows the cover a list was left by where the slides are not there yet, which
 * is white otherwise (F53-AC4). The page waits for it (opened-slide-page.tsx), so
 * it is a script of its own and as small as it can be. From what another script
 * reads too it takes types alone, or the build would have it load another file.
 */
const KEY: typeof OPENED_SLIDE = 'opened-slide'
const WIDTH: typeof PICTURE_WIDTH = 480
const HEIGHT: typeof PICTURE_HEIGHT = 270
const SIDE: typeof FACE_SIDE = 96
const SHOWN: typeof SHOWN_MESSAGE = 'slide:shown'
const TRANSLATED: typeof TRANSLATED_MESSAGE = 'slide:translated'
const KEPT: typeof WORDS_KEPT = 'data-words-kept'
const AWAITED_MS: typeof WORDS_MS = 2000
const CHOSEN: typeof READING_TRANSLATION_STATE_EVENT =
  'reading-translation-state'
const PAGE: typeof PAGE_MESSAGE = 'slide:page'
const AWAY: typeof NOTES_AWAY = 'notes-away'
const ASKED: typeof TO_NOTES = '#notes'
const TAB: typeof NOTES_TAB = 'data-notes-tab'
const PICTURE: typeof FIRST_PICTURE = 'data-first-picture'
const FADES: typeof GOING = 'going'
const FADE: typeof FADE_MS = 180

/**
 * After so long the frame shows whatever it has: slides that load something
 * without end, and the player of another site, which says nothing and may be
 * there long before all of it has loaded.
 */
const LONGEST_MS = { slides: 8000, player: 3000 }
/** So long after their frame has loaded, slides that tell anything have begun to. */
const WORD_MS = 100

/** Whether what was kept is whole; the tab may hold that of an older service. */
const isWhole = ({ title, picture, face }: OpenedSlide) =>
  typeof title === 'string' &&
  (picture === null || picture.length === 3 * WIDTH * HEIGHT) &&
  (!face || face.length === 3 * SIDE * SIDE)

/** Drawn there and then, for the first picture of the page to have it. */
function drawn(picture: string, width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const pixels = new ImageData(pixelsOf(picture), width, height)
  canvas.getContext('2d')?.putImageData(pixels, 0, 0)
  return canvas
}

function coverOf({ picture, title }: OpenedSlide) {
  const face = document.createElement('span')
  face.className = 'slide-face opened-cover'
  face.setAttribute('aria-hidden', 'true')
  if (picture) face.appendChild(drawn(picture, WIDTH, HEIGHT))
  else {
    const name = document.createElement('span')
    name.className = 'slide-title'
    name.textContent = title
    face.appendChild(name)
  }
  return face
}

/** What the list left for this page, once; null for any other way here. */
function openedHere() {
  try {
    const kept = sessionStorage.getItem(KEY)
    sessionStorage.removeItem(KEY)
    const opened = JSON.parse(kept ?? 'null') as OpenedSlide | null
    return opened?.path === location.pathname && isWhole(opened) ? opened : null
  } catch {
    return null
  }
}

/** Lays the cover over the frame until something of the slides is drawn. */
function stand(cover: HTMLElement, frame: HTMLIFrameElement) {
  frame.parentNode!.insertBefore(cover, frame.nextSibling)
  const listening = new AbortController()
  const { signal } = listening
  const there = () => {
    if (signal.aborted) return
    listening.abort()
    // What the frame has now is drawn with the next picture.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        cover.classList.add(FADES)
        setTimeout(() => cover.remove(), FADE)
      }),
    )
  }
  // After so long it goes whatever they do.
  let timer = setTimeout(
    there,
    LONGEST_MS[frame.id === 'deck' ? 'slides' : 'player'],
  )
  // Some say another page first, and go to the one that was asked for as they load.
  const opened = Number(frame.src.split('#')[1] ?? 1)
  let wereThere = opened === 1
  let areDrawn = false
  let areTranslated = false
  // As slides-drawn-client.ts hears of it, which is a part of another script.
  let doTell = false
  addEventListener(
    'message',
    ({ source, data }) => {
      if (source !== frame.contentWindow) return
      const type = String(data?.type)
      doTell ||= type.startsWith('slide:')
      // They have the keys, and may be turned before there is anything of them.
      const isTurned = type === PAGE && data.page !== opened && wereThere
      wereThere ||= type === PAGE && data.page === opened
      // They may be translated before there is anything of them to be seen.
      areTranslated ||= type === TRANSLATED
      const isFirst = type === SHOWN && !areDrawn
      areDrawn ||= isFirst
      const isAwaited = !areTranslated && frame.hasAttribute(KEPT)
      if (isTurned || (areDrawn && !isAwaited)) return there()
      // Their words came with the page: they are in the reader's language in a moment.
      if (!isFirst) return
      clearTimeout(timer)
      timer = setTimeout(there, AWAITED_MS)
    },
    { signal },
  )
  // It may be in the language of the reader, who asks for the original (F50-AC301).
  document.addEventListener(
    CHOSEN,
    (event) => {
      if ((event as CustomEvent).detail.kind === 'original') there()
    },
    { capture: true, signal },
  )
  const loaded = () => {
    if (!doTell) there()
  }
  frame.addEventListener('load', () => setTimeout(loaded, WORD_MS), { signal })
  // A press is not for something that cannot be seen: it shows what is there, and leaves
  // the slides the keys.
  cover.addEventListener('mousedown', (event) => event.preventDefault())
  cover.addEventListener('click', there, { signal })
}

/** The reader has put their notes away: the slides make no room for them (F48-AC157). */
function areAway() {
  try {
    return localStorage.getItem(AWAY) !== null
  } catch {
    return false
  }
}

/**
 * A day of the activity led here for the notes on these slides (F54-AC5). They come out
 * if they were put away, and the next time the page is the one that anybody opens.
 */
function isAskedForNotes() {
  if (location.hash !== ASKED) return false
  history.replaceState(history.state, '', location.pathname + location.search)
  try {
    localStorage.removeItem(AWAY)
  } catch {
    // Where nothing is kept, nothing is put away.
  }
  return true
}

/** Does it with the first element that there is of a kind, as the page is read on. */
function asItComes(selector: string, act: (element: Element) => void) {
  const reading = new MutationObserver(() => {
    const element = document.querySelector(selector)
    if (!element) return
    reading.disconnect()
    act(element)
  })
  reading.observe(document, { childList: true, subtree: true })
  document.addEventListener('DOMContentLoaded', () => reading.disconnect())
}

const opened = openedHere()
if (document.readyState === 'loading') {
  // The page is read on from here, and the browser draws none of it before that.
  if (opened) {
    const cover = coverOf(opened)
    // It is what one came by, and there is nothing under it but the slides.
    document.documentElement.removeAttribute(PICTURE)
    asItComes('.slide-page > .stage > iframe', (frame) =>
      stand(cover, frame as HTMLIFrameElement),
    )
    // Over the letter of their name, and under their picture once that has come.
    if (opened.face) {
      const face = drawn(opened.face, SIDE, SIDE)
      asItComes('.slide-page .author-face', (place) => {
        place.insertBefore(face, place.firstChild)
        // It goes once that can be drawn: another one may let through what is under it.
        const come = ({ target }: Event) =>
          (target as HTMLImageElement).decode().then(
            () => face.remove(),
            // Given another address meanwhile: that one comes too, or there is none.
            () => {},
          )
        place.addEventListener('load', come, { capture: true })
      })
    }
  }
  const isAsked = isAskedForNotes()
  const isAway = areAway()
  if (isAway || isAsked)
    asItComes('.slide-page', (page) => {
      const notes = page.getAttribute('data-notes')
      if (isAway && notes === '') page.removeAttribute('data-notes')
      // The last of them may be deleted by now.
      if (isAsked && notes !== null) page.setAttribute(TAB, '')
    })
}
