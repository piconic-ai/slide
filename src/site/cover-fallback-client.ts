import { nameOwnWords } from '../share/own-words-client'

/** Whether the mark of a slide that waits for its cover is there to be seen. */
function waitsInSight(holder: Element) {
  if (!holder.hasAttribute('data-hold-name')) return false
  if (getComputedStyle(holder, '::before').opacity !== '1') return false
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return false
  const { top, bottom, left, right } = holder.getBoundingClientRect()
  return bottom > 0 && right > 0 && top < innerHeight && left < innerWidth
}

const markLoaded = (image: HTMLImageElement) =>
  image.parentElement?.setAttribute('data-loaded', '')

/**
 * Shows the covers of a part of the page that the browser has already. It would
 * tell of them later, and they would be missing for a moment until then.
 */
export function showCoversThere(part: Document | Element) {
  for (const image of part.querySelectorAll<HTMLImageElement>(
    'img[data-cover]',
  ))
    if (image.complete && image.naturalWidth) markLoaded(image)
}

/**
 * Shows a cover that has come. Where a reader saw the mark waiting for it, it
 * comes forward out of that mark (src/site/cover-wait.css, F03-AC292).
 */
async function land(image: HTMLImageElement) {
  const holder = image.parentElement
  if (!holder || holder.hasAttribute('data-landing')) return
  // It has come before, and another picture has taken its place (F50-AC254).
  if (holder.hasAttribute('data-loaded')) return
  if (!waitsInSight(holder)) return markLoaded(image)
  // The picture is ready to be drawn from the first moment on.
  await image.decode().catch(() => undefined)
  holder.setAttribute('data-landing', '')
  await Promise.allSettled(image.getAnimations().map((each) => each.finished))
  holder.removeAttribute('data-landing')
  markLoaded(image)
}

/**
 * Hide failed cover and face images so their server-rendered title or initial remains visible,
 * and show a cover once all of it has come. The document says that this is looked
 * after (data-covers): until then its covers show by themselves.
 */
export function mountCoverFallbacks(doc: Document) {
  const failed = new WeakSet<HTMLImageElement>()
  function hide(image: HTMLImageElement) {
    if (
      image.hidden ||
      !image.complete ||
      image.naturalWidth ||
      !image.getAttribute('src')
    )
      return
    // A cover in the language of the reader gives way to the slides' own (F50-AC300).
    if (nameOwnWords(image)) return
    failed.add(image)
    image.hidden = true
  }
  const onError = (event: Event) => {
    const image = event.target
    if (image instanceof HTMLImageElement && image.hasAttribute('data-cover'))
      hide(image)
  }
  const onLoad = (event: Event) => {
    const image = event.target
    if (!(image instanceof HTMLImageElement) || !image.naturalWidth) return
    if (failed.delete(image)) image.hidden = false
    if (image.hasAttribute('data-cover')) void land(image)
  }
  const listeners = new AbortController()
  const options = { capture: true, signal: listeners.signal }
  doc.addEventListener('error', onError, options)
  doc.addEventListener('load', onLoad, options)
  for (const image of doc.querySelectorAll<HTMLImageElement>('img[data-cover]'))
    hide(image)
  showCoversThere(doc)
  doc.documentElement.setAttribute('data-covers', '')
  return () => {
    listeners.abort()
    doc.documentElement.removeAttribute('data-covers')
  }
}
