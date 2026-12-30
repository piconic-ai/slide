import type { PAGE_MESSAGE } from '../pages/script'
import { slidesFrame, whenDrawn } from './slides-drawn-client'
import type { FADE_MS, FIRST_PICTURE, GOING } from './slides-first'

const MARK: typeof FIRST_PICTURE = 'data-first-picture'
const FADES: typeof GOING = 'going'
const FADE: typeof FADE_MS = 180
const PAGE: typeof PAGE_MESSAGE = 'slide:page'

/** After so long the frame shows whatever it has: slides may load something without end. */
export const LONGEST_MS = 8000

/**
 * The picture of the first page stands in the place of the slides until these have drawn
 * something (F03-AC290). It is a part of the script that the page waits for
 * (slides-first-client.ts), and so there from the first of it on. Where that does not
 * come, there is no picture: nothing would take it away again.
 */
export function showFirstPicture() {
  const root = document.documentElement
  root.setAttribute(MARK, '')
  const standing = new AbortController()
  const { signal } = standing
  const end = () => {
    if (signal.aborted) return
    standing.abort()
    // One that comes after the slides would only lie over them for a moment.
    const picture = document.querySelector<HTMLImageElement>('.first-picture')
    if (!picture?.complete) return root.removeAttribute(MARK)
    // What the frame has now is drawn with the next picture.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        // Somebody who came by the cover of a list has not seen it.
        if (!root.hasAttribute(MARK)) return
        root.setAttribute(MARK, FADES)
        setTimeout(() => root.removeAttribute(MARK), FADE)
      }),
    )
  }
  whenDrawn(end, signal)
  const isOnIt = ({ target }: Event) =>
    (target as Element).matches('.first-picture')
  // They have the keys from the start, and may be turned before there is anything of them.
  window.addEventListener(
    'message',
    ({ source, data }) => {
      const isTurned = data?.type === PAGE && data.page > 1
      if (isTurned && source === slidesFrame()?.contentWindow) end()
    },
    { signal },
  )
  // One that does not come would lie there unseen and take what is meant for the slides.
  document.addEventListener(
    'error',
    (event) => {
      if (isOnIt(event)) end()
    },
    { capture: true, signal },
  )
  // A press is not for something that cannot be seen: it shows what is there, and leaves
  // the slides the keys.
  document.addEventListener(
    'mousedown',
    (event) => {
      if (isOnIt(event)) event.preventDefault()
    },
    { signal },
  )
  document.addEventListener(
    'click',
    (event) => {
      if (isOnIt(event)) end()
    },
    { signal },
  )
  const timer = setTimeout(end, LONGEST_MS)
  signal.addEventListener('abort', () => clearTimeout(timer))
}
