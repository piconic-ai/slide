import type { SHOWN_MESSAGE } from '../pages/script'

const SHOWN: typeof SHOWN_MESSAGE = 'slide:shown'
/** So long after their frame has loaded, slides that tell anything have begun to. */
export const WORD_MS = 100

/** The frame of the slides, or of the player of another site in their place. */
export const slidesFrame = () =>
  document.querySelector<HTMLIFrameElement>('.stage > iframe')

/** What an author alone may see is sent for by a form, and the frame begins empty. */
function isEmpty(slides: HTMLIFrameElement) {
  try {
    return slides.contentWindow?.location.href === 'about:blank'
  } catch {
    // It is of another origin by now.
    return false
  }
}

/**
 * Does it when the slides of the page have drawn something, and maybe once more. Those
 * that have the script of the service tell so, which may be long after their frame has
 * loaded. Of others there is no better sign than that. It is heard from before the page is
 * read, by a script that the page waits for: from what another one reads too this takes
 * types alone, or the build would have that load another file.
 */
export function whenDrawn(act: () => void, signal: AbortSignal) {
  let doTell = false
  window.addEventListener(
    'message',
    ({ source, data }) => {
      if (!source || source !== slidesFrame()?.contentWindow) return
      const type = String(data?.type)
      doTell ||= type.startsWith('slide:')
      if (type === SHOWN) act()
    },
    { signal },
  )
  const loaded = () => {
    if (!doTell && !signal.aborted) act()
  }
  document.addEventListener(
    'load',
    ({ target }) => {
      const slides = slidesFrame()
      if (slides && target === slides && !isEmpty(slides))
        setTimeout(loaded, WORD_MS)
    },
    { capture: true, signal },
  )
}
