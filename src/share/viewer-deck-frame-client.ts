const shareLink =
  /^\/@[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9][a-z0-9-]{0,63}(?:\/[1-9][0-9]{0,3})?$/

/** A deck is on another origin; its followed-link handoff is on the viewer's. */
function frameLocation(frame: HTMLIFrameElement) {
  try {
    const href = frame.contentWindow?.location.href
    return href && new URL(href).origin === location.origin
      ? 'service'
      : 'empty'
  } catch {
    return 'deck'
  }
}

export function watchViewerDeck(frame: HTMLIFrameElement) {
  let shown = frameLocation(frame) === 'deck'
  let restored = false
  let away = false
  // The deck's address is put in place once per page show: asked again while
  // that is under way, the frame would start the same navigation twice.
  let replacing = false
  const restore = () => {
    if (
      replacing ||
      !frame.hasAttribute('src') ||
      frameLocation(frame) !== 'service'
    )
      return
    replacing = true
    frame.contentWindow?.location.replace(frame.src)
  }
  const loaded = () => {
    replacing = false
    if (frameLocation(frame) === 'deck') shown = true
  }
  const leave = () => {
    away = true
    shown = false
  }
  const resume = () => {
    away = false
    replacing = false
    if (!frame.isConnected) return
    if (frameLocation(frame) === 'deck') shown = true
    else restore()
  }
  const forwarded = (event: MessageEvent) => {
    if (
      away ||
      !frame.isConnected ||
      event.origin !== location.origin ||
      event.source !== frame.contentWindow
    )
      return
    if (event.data?.type !== 'slide:open') return
    if (!shown) {
      if (!restored) {
        restored = true
        restore()
      }
      return
    }
    const path = event.data.path
    if (typeof path !== 'string' || !shareLink.test(path)) return
    shown = false
    location.assign(path)
  }
  const listeners = new AbortController()
  const options = { signal: listeners.signal }
  frame.addEventListener('load', loaded, options)
  // iOS forwards touches to a cross-origin deck when the frame element handles touchstart.
  frame.addEventListener('touchstart', () => {}, { ...options, passive: true })
  window.addEventListener('message', forwarded, options)
  window.addEventListener('pageshow', resume, options)
  window.addEventListener('pagehide', leave, options)
  // The frame may already have loaded by the time this component mounts.
  if (frameLocation(frame) === 'service') restore()
  // The keys turn the pages from the start.
  if (!document.activeElement || document.activeElement === document.body)
    focusSlides(frame, listeners.signal)
  return () => listeners.abort()
}

/**
 * Gives the slides the keyboard. Nobody went to them, so no outline marks them until
 * somebody comes back to them.
 */
export function focusSlides(frame: HTMLIFrameElement, signal?: AbortSignal) {
  frame.focus({ preventScroll: true })
  frame.setAttribute('data-focused-first', '')
  frame.addEventListener(
    'blur',
    () => frame.removeAttribute('data-focused-first'),
    { once: true, signal },
  )
}
