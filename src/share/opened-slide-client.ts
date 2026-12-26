import { pixelsOf } from './opened-picture-read'
import type { OPENED_SLIDE, OpenedPicture, OpenedSlide } from './opened-slide'

/**
 * Shows the cover a list was left by where the slides are not there yet, which
 * is black otherwise (F53-AC4). It runs before the page is drawn first, so it is
 * a script of its own and as small as it can be. From what another script reads
 * too it takes types alone, or the build would have it load another file.
 */
const KEY: typeof OPENED_SLIDE = 'opened-slide'

/**
 * After so long the frame shows whatever it has: slides that load something
 * without end, and the player of another site, which says nothing and may be
 * there long before all of it has loaded.
 */
const LONGEST_MS = { slides: 8000, player: 3000 }

/** Drawn there and then, for the first picture of the page to have it. */
function drawn({ width, height, letters }: OpenedPicture) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const pixels = new ImageData(pixelsOf(letters), width, height)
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
    return opened?.path === location.pathname ? coverOf(opened) : null
  } catch {
    return null
  }
}

const frame = document.querySelector<HTMLIFrameElement>(
  '.slide-page > .stage > iframe',
)
const cover = frame && coverHere()
if (cover) {
  frame.parentNode!.insertBefore(cover, frame.nextSibling)
  const listening = new AbortController()
  const { signal } = listening
  const there = () => {
    listening.abort()
    // What the frame has now is drawn with the next picture.
    requestAnimationFrame(() => requestAnimationFrame(() => cover.remove()))
  }
  // Slides of ours say which page they are at before all of it has loaded, and
  // can be turned from then on.
  addEventListener(
    'message',
    ({ source, data }) => {
      if (source === frame.contentWindow && data?.type === 'slide:page') there()
    },
    { signal },
  )
  frame.addEventListener('load', there, { signal })
  // The frame may have loaded before this ran. The page does so after it.
  addEventListener('load', there, { signal })
  setTimeout(there, LONGEST_MS[frame.id === 'deck' ? 'slides' : 'player'])
}
