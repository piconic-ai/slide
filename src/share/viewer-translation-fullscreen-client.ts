import { inFullscreen } from './viewer-translation'

export function observeFrameFullscreen(
  frame: HTMLIFrameElement,
  onChange: (fullscreen: boolean) => void,
): Readonly<{ fullscreen: () => boolean; dispose: () => void }> {
  const root = document.documentElement
  const fullscreen = () =>
    inFullscreen({
      fullscreenElement: document.fullscreenElement,
      frame,
      pseudo: frame.hasAttribute('data-pseudo-fullscreen'),
      reading: root.classList.contains('reading-fullscreen'),
    })
  let previous = fullscreen()
  const update = () => {
    const current = fullscreen()
    if (current === previous) return
    previous = current
    onChange(current)
  }
  const listeners = new AbortController()
  document.addEventListener('fullscreenchange', update, {
    signal: listeners.signal,
  })
  const observer = new MutationObserver(update)
  observer.observe(frame, {
    attributes: true,
    attributeFilter: ['data-pseudo-fullscreen'],
  })
  observer.observe(root, { attributes: true, attributeFilter: ['class'] })
  return {
    fullscreen,
    dispose() {
      listeners.abort()
      observer.disconnect()
    },
  }
}
