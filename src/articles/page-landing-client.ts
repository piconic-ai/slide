import type { PAGE_MESSAGE } from '../pages/script'
import { parsePage } from '../share/path'
import type { SET } from '../site/springs'

// From what another script reads too this takes types alone, or the build would
// have every page load one more file.
const WAY: typeof SET = {
  duration: 230,
  easing: 'cubic-bezier(0.2, 0.85, 0.25, 1)',
}
const PAGE: typeof PAGE_MESSAGE = 'slide:page'
/** Slides that do not say that they are on the page are shown after so long. */
const LONGEST_MS = 1500

/** Ends the landing before this one, which may still be on its way. */
let end = () => {}

/**
 * The page that is pressed in the article goes to where the slides are, growing
 * to their size, and stays over them until they are on that page (F53-AC10). It is
 * the page itself, a picture or a frame, whose own place is off the screen by
 * then. The slides are asked for the page before, and the window is on its way.
 */
export function landOnSlides(
  link: HTMLElement,
  frame: HTMLIFrameElement,
  page: number,
) {
  end()
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const pressed = link.closest<HTMLElement>('[data-article-frame]') ?? link
  const from = pressed.getBoundingClientRect()
  frame.scrollIntoView({ block: 'start', behavior: 'instant' })
  const own = pressed.getBoundingClientRect()
  const to = frame.getBoundingClientRect()
  const at = ({ left, top, width }: DOMRect) => ({
    transformOrigin: '0 0',
    transform: `translate(${left - own.left}px, ${top - own.top}px) scale(${width / own.width})`,
  })
  const moving = pressed.animate([at(from), at(to)], { ...WAY, fill: 'both' })
  // The slides are see-through until it is there. Off the screen until now, they
  // are black in the first picture, and show the same page after that.
  Object.assign(frame.style, { opacity: '0', transition: 'none' })
  // Over the slides and all that stands between, and in the way of no press.
  const over = { position: 'relative', zIndex: '3', pointerEvents: 'none' }
  Object.assign(pressed.style, over)
  const listening = new AbortController()
  const { signal } = listening
  const rest = () => {
    if (signal.aborted) return
    listening.abort()
    moving.cancel()
    Object.assign(frame.style, { opacity: '', transition: '' })
    for (const name of Object.keys(over) as (keyof typeof over)[])
      pressed.style[name] = ''
  }
  end = rest
  // The slides draw the page after they say that they are on it.
  const landed = () => requestAnimationFrame(() => requestAnimationFrame(rest))
  // The address follows the slides, and has no number on their first page.
  let isThere = parsePage(location.pathname.split('/')[3] ?? '1') === page
  window.addEventListener(
    'message',
    ({ source, data }) => {
      if (source !== frame.contentWindow || data?.type !== PAGE) return
      const wasThere = isThere
      isThere = data.page === page
      // The reader has gone on from it, and is not to see it any more.
      if (wasThere && !isThere) rest()
      else if (isThere && moving.playState === 'finished') landed()
    },
    { signal },
  )
  moving.addEventListener(
    'finish',
    () => {
      frame.style.opacity = ''
      if (isThere) landed()
    },
    { signal },
  )
  setTimeout(rest, LONGEST_MS)
}
