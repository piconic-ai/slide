import { framePageRequest } from './frame-page-navigation'

// Article links and sticky notes share the latest pending jump for each frame.
const frames = new WeakMap<
  HTMLIFrameElement,
  ReturnType<typeof navigation> & { users: number }
>()

export function framePageNavigation(frame: HTMLIFrameElement) {
  let entry = frames.get(frame)
  if (!entry) {
    entry = { ...navigation(frame), users: 0 }
    frames.set(frame, entry)
  }
  const active = entry
  active.users++
  return {
    open: active.open,
    dispose() {
      if (--active.users === 0) {
        active.dispose()
        frames.delete(frame)
      }
    },
  }
}

function navigation(frame: HTMLIFrameElement) {
  const listeners = new AbortController()
  const options = { signal: listeners.signal }
  let sequence = 0
  let pending:
    | {
        id: number
        timer: ReturnType<typeof setTimeout>
        origin: string
        source: Window
      }
    | undefined

  function clear() {
    clearTimeout(pending?.timer)
    pending = undefined
  }

  function open(page: number, onlyIfNeeded = false) {
    const source = frame.contentWindow
    if (!source) return false
    clear()
    const address = frame.src
    const id = ++sequence
    const { origin, message, fallback } = framePageRequest(
      address,
      frame.dataset.origin,
      page,
      id,
    )
    source.postMessage(message, origin)
    const timer = setTimeout(() => {
      pending = undefined
      if (
        !frame.isConnected ||
        frame.src !== address ||
        source !== frame.contentWindow
      )
        return
      try {
        source.location.replace(fallback)
      } catch {
        frame.src = fallback
      }
    }, 500)
    pending = { id, timer, origin, source }
    if (onlyIfNeeded) {
      const bounds = frame.getBoundingClientRect()
      // Only a frame that is wholly on screen needs no scrolling; a sliver
      // of it showing would leave the reader looking at nothing happening.
      if (bounds.top >= 0 && bounds.bottom <= window.innerHeight) return true
    }
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    frame.scrollIntoView({
      block: 'start',
      behavior: still ? 'auto' : 'smooth',
    })
    return true
  }

  window.addEventListener(
    'message',
    (event) => {
      if (
        pending &&
        event.source === pending.source &&
        event.origin === pending.origin &&
        event.data?.type === 'slide:opened' &&
        event.data.id === pending.id
      )
        clear()
    },
    options,
  )
  window.addEventListener('pagehide', clear, options)
  function dispose() {
    clear()
    listeners.abort()
  }
  return { open, dispose }
}
