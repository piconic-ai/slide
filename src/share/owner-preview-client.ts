type PreviewProblem = 'unsupported' | 'expired'

const launchTimes = new WeakMap<HTMLFormElement, number>()

/** Open the server-rendered form only once, even if its notice mounts again. */
export function mountOwnerPreview(
  notice: HTMLElement,
  show: (reason: PreviewProblem) => void,
) {
  const form = notice
    .closest('main')
    ?.querySelector<HTMLFormElement>('form[data-owner-launch]')
  const frame = form
    ?.closest('.stage')
    ?.querySelector<HTMLIFrameElement>('iframe#deck[data-share]')
  const origin = frame?.dataset.origin
  if (!form || !frame || !origin || form.target !== frame.name) return

  const previous = launchTimes.get(form)
  const started = previous ?? Date.now()
  let away = false
  let reloading = false
  const current = () =>
    !away && notice.isConnected && frame.isConnected && form.isConnected
  const resume = () => {
    if (!current() || reloading || document.visibilityState !== 'visible')
      return
    // A restored document needs a fresh one-time token before the five-minute session expires.
    if (Date.now() - started > 240_000) {
      reloading = true
      location.reload()
    }
  }
  const restored = (event: PageTransitionEvent) => {
    away = false
    if (event.persisted) resume()
  }
  const leave = () => {
    away = true
  }
  const unavailable = (event: MessageEvent) => {
    if (
      !current() ||
      event.source !== frame.contentWindow ||
      event.origin !== origin
    )
      return
    if (event.data?.type !== 'slide:preview-unavailable') return
    const expired =
      event.data.reason === 'expired' || Date.now() - started > 300_000
    show(expired ? 'expired' : 'unsupported')
  }
  const listeners = new AbortController()
  const options = { signal: listeners.signal }
  window.addEventListener('message', unavailable, options)
  window.addEventListener('pagehide', leave, options)
  window.addEventListener('pageshow', restored, options)
  document.addEventListener('visibilitychange', resume, options)
  if (previous === undefined) {
    launchTimes.set(form, started)
    form.submit()
  }
  return () => listeners.abort()
}
