import { pixelsOf } from './opened-picture-read'
import type { SHOWN_MESSAGE } from '../pages/script'
import type { NOTES_AWAY } from '../sticky-notes/notes-away'
import type {
  OPENED_SLIDE,
  OpenedSlide,
  PICTURE_HEIGHT,
  PICTURE_WIDTH,
} from './opened-slide'

/**
 * Shows the cover a list was left by where the slides are not there yet, which
 * is black otherwise (F53-AC4). The page waits for it (opened-slide-page.tsx), so
 * it is a script of its own and as small as it can be. From what another script
 * reads too it takes types alone, or the build would have it load another file.
 */
const KEY: typeof OPENED_SLIDE = 'opened-slide'
const WIDTH: typeof PICTURE_WIDTH = 480
const HEIGHT: typeof PICTURE_HEIGHT = 270
const SHOWN: typeof SHOWN_MESSAGE = 'slide:shown'
const AWAY: typeof NOTES_AWAY = 'notes-away'

/**
 * After so long the frame shows whatever it has: slides that load something
 * without end, and the player of another site, which says nothing and may be
 * there long before all of it has loaded.
 */
const LONGEST_MS = { slides: 8000, player: 3000 }

/** Whether what was kept is whole; the tab may hold that of an older service. */
const isWhole = (opened: OpenedSlide) =>
  typeof opened.title === 'string' &&
  (opened.picture === null || opened.picture.length === 3 * WIDTH * HEIGHT)

/** Drawn there and then, for the first picture of the page to have it. */
function drawn(picture: string) {
  const canvas = document.createElement('canvas')
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const pixels = new ImageData(pixelsOf(picture), WIDTH, HEIGHT)
  canvas.getContext('2d')?.putImageData(pixels, 0, 0)
  return canvas
}

function coverOf({ picture, title }: OpenedSlide) {
  const face = document.createElement('span')
  face.className = 'slide-face opened-cover'
  face.setAttribute('aria-hidden', 'true')
  if (picture) face.appendChild(drawn(picture))
  else {
    const name = document.createElement('span')
    name.className = 'slide-title'
    name.textContent = title
    face.appendChild(name)
  }
  return face
}

/** What the list left for this page, once; null for any other way here. */
function coverHere() {
  try {
    const kept = sessionStorage.getItem(KEY)
    sessionStorage.removeItem(KEY)
    const opened = JSON.parse(kept ?? 'null') as OpenedSlide | null
    return opened?.path === location.pathname && isWhole(opened)
      ? coverOf(opened)
      : null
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
    listening.abort()
    // What the frame has now is drawn with the next picture.
    requestAnimationFrame(() => requestAnimationFrame(() => cover.remove()))
  }
  addEventListener(
    'message',
    ({ source, data }) => {
      if (source === frame.contentWindow && data?.type === SHOWN) there()
    },
    { signal },
  )
  frame.addEventListener('load', there, { signal })
  // A press is not for something that cannot be seen: it shows what is there.
  cover.addEventListener('click', there, { signal })
  setTimeout(there, LONGEST_MS[frame.id === 'deck' ? 'slides' : 'player'])
}

/** The reader has put their notes away: the slides make no room for them (F48-AC122). */
function areAway() {
  try {
    return localStorage.getItem(AWAY) !== null
  } catch {
    return false
  }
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

const cover = coverHere()
if (document.readyState === 'loading') {
  // The page is read on from here, and the browser draws none of it before that.
  if (cover)
    asItComes('.slide-page > .stage > iframe', (frame) =>
      stand(cover, frame as HTMLIFrameElement),
    )
  if (areAway())
    asItComes('.slide-page', (page) => {
      if (page.getAttribute('data-notes') === '')
        page.removeAttribute('data-notes')
    })
}
