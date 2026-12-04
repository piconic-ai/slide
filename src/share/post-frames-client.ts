import { X_POST_ORIGIN } from './x-post'

/** Listen before starting the widgets, including a cached post that replies immediately. */
export function loadPostFrames(frames: readonly HTMLIFrameElement[]) {
  let away = false
  const resize = (event: MessageEvent) => {
    if (away || event.origin !== X_POST_ORIGIN) return
    const message = event.data?.['twttr.embed']
    if (message?.method !== 'twttr.private.resize') return
    const height = message.params?.[0]?.height
    if (typeof height !== 'number' || !Number.isFinite(height) || height < 1)
      return
    const frame = frames.find((item) => item.contentWindow === event.source)
    if (
      frame?.isConnected &&
      frame.getAttribute('src') === frame.dataset.viewerPostSrc
    ) {
      frame.height = String(Math.min(4096, Math.ceil(height)))
    }
  }
  const listeners = new AbortController()
  const options = { signal: listeners.signal }
  window.addEventListener('message', resize, options)
  window.addEventListener(
    'pagehide',
    () => {
      away = true
    },
    options,
  )
  window.addEventListener(
    'pageshow',
    () => {
      away = false
    },
    options,
  )
  for (const frame of frames) {
    const src = frame.dataset.viewerPostSrc
    if (src && !frame.hasAttribute('src')) frame.src = src
  }
  return () => listeners.abort()
}
