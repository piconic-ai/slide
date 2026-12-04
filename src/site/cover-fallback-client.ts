/** Hide failed cover and face images so their server-rendered title or initial remains visible. */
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
    if (
      image instanceof HTMLImageElement &&
      image.naturalWidth &&
      failed.delete(image)
    )
      image.hidden = false
  }
  const listeners = new AbortController()
  const options = { capture: true, signal: listeners.signal }
  doc.addEventListener('error', onError, options)
  doc.addEventListener('load', onLoad, options)
  for (const image of doc.querySelectorAll<HTMLImageElement>('img[data-cover]'))
    hide(image)
  return () => listeners.abort()
}
