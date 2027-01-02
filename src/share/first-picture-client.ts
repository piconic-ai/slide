import type { PAGE_MESSAGE } from '../pages/script'
import type { TRANSLATED_MESSAGE } from '../pages/translation'
import { slidesFrame, whenDrawn } from './slides-drawn-client'
import type {
  FADE_MS,
  FIRST_PICTURE,
  GOING,
  WORDS_KEPT,
  WORDS_MS,
} from './slides-first'
import type { READING_TRANSLATION_STATE_EVENT } from './viewer-translation-events'

const MARK: typeof FIRST_PICTURE = 'data-first-picture'
const FADES: typeof GOING = 'going'
const FADE: typeof FADE_MS = 180
const PAGE: typeof PAGE_MESSAGE = 'slide:page'
const TRANSLATED: typeof TRANSLATED_MESSAGE = 'slide:translated'
const KEPT: typeof WORDS_KEPT = 'data-words-kept'
const AWAITED_MS: typeof WORDS_MS = 2000
const CHOSEN: typeof READING_TRANSLATION_STATE_EVENT =
  'reading-translation-state'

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
  const isThere = () =>
    document.querySelector<HTMLImageElement>('.first-picture')?.complete ===
    true
  const end = () => {
    if (signal.aborted) return
    standing.abort()
    // One that comes after the slides would only lie over them for a moment.
    if (!isThere()) return root.removeAttribute(MARK)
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
  let timer = setTimeout(end, LONGEST_MS)
  signal.addEventListener('abort', () => clearTimeout(timer))
  let areDrawn = false
  let areTranslated = false
  const drawn = () => {
    const isFirst = !areDrawn
    areDrawn = true
    const isAwaited = !areTranslated && slidesFrame()?.hasAttribute(KEPT)
    if (!isAwaited || !isThere()) return end()
    // They are in the language of the reader in a moment (F50-AC301). What they say may
    // be something else than was kept, though.
    if (!isFirst) return
    clearTimeout(timer)
    timer = setTimeout(end, AWAITED_MS)
  }
  whenDrawn(drawn, signal)
  const isOnIt = ({ target }: Event) =>
    (target as Element).matches('.first-picture')
  window.addEventListener(
    'message',
    ({ source, data }) => {
      if (!source || source !== slidesFrame()?.contentWindow) return
      // They may be translated before there is anything of them to be seen.
      areTranslated ||= data?.type === TRANSLATED
      // They have the keys from the start, and may be turned before that, too.
      const isTurned = data?.type === PAGE && data.page > 1
      if (isTurned || (areDrawn && areTranslated)) end()
    },
    { signal },
  )
  // It may be in the language of the reader, who asks for the original (F50-AC301).
  document.addEventListener(
    CHOSEN,
    (event) => {
      if ((event as CustomEvent).detail.kind === 'original') end()
    },
    { capture: true, signal },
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
}
