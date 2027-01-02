import { holdAtEdges } from './window-edges-client'

/** Only the current viewer may focus a frame or release its own scroll lock. */
export function viewerFullscreen(button: HTMLButtonElement) {
  const layout = button.closest('.viewer-layout')
  const frame = layout?.querySelector<HTMLIFrameElement>(
    '.stage > iframe#deck[data-share]',
  )
  const exit = layout?.querySelector<HTMLButtonElement>(
    '.stage > [data-viewer-fullscreen-exit]',
  )
  if (!frame || !exit) return
  let generation = 0
  let previousOverflow: string | undefined
  const restore = (focus: boolean) => {
    generation++
    if (previousOverflow === undefined) return
    frame.removeAttribute('data-pseudo-fullscreen')
    exit.hidden = true
    holdAtEdges('page')
    document.documentElement.style.overflow = previousOverflow
    previousOverflow = undefined
    if (focus && button.isConnected) button.focus()
  }
  const open = async () => {
    const mine = ++generation
    if (
      typeof frame.requestFullscreen === 'function' &&
      document.fullscreenEnabled
    ) {
      try {
        await frame.requestFullscreen()
        if (mine === generation && frame.isConnected) frame.focus()
        return
      } catch {
        // Some browsers expose the API but cannot enter fullscreen for this iframe.
      }
    }
    if (
      mine !== generation ||
      !frame.isConnected ||
      previousOverflow !== undefined
    )
      return
    previousOverflow = document.documentElement.style.overflow
    frame.setAttribute('data-pseudo-fullscreen', '')
    document.documentElement.style.overflow = 'hidden'
    exit.hidden = false
    holdAtEdges('stage')
    exit.focus()
  }
  const leave = () => restore(false)
  const close = () => restore(true)
  const escape = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && previousOverflow !== undefined) close()
  }
  const listeners = new AbortController()
  const options = { signal: listeners.signal }
  exit.addEventListener('click', close, options)
  document.addEventListener('keydown', escape, options)
  window.addEventListener('pagehide', leave, options)
  return {
    open,
    dispose() {
      listeners.abort()
      leave()
    },
  }
}
