import { FRAME_SESSION_MS, shouldRenewPreview } from './preview-renewal'
import { pageOfSlidePath } from './page-nav'
import { mint, type ReadingPreviewLaunch } from './reading-launch-client'

type PreviewProblem = 'unsupported' | 'expired'

const launchTimes = new WeakMap<HTMLFormElement, number>()

/** Open the server-rendered form only once, even if its notice mounts again. */
export function mountOwnerPreview(
  notice: HTMLElement,
  show: (reason: PreviewProblem | null) => void,
  renewal?: ReadingPreviewLaunch,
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
  let started = previous ?? Date.now()
  let disposed = false
  let away = false
  let reloading = false
  const current = () =>
    !disposed &&
    !away &&
    notice.isConnected &&
    frame.isConnected &&
    form.isConnected
  const refresh = async (launch: ReadingPreviewLaunch) => {
    try {
      const token = await mint(launch.mintPath, launch.deploymentId)
      if (!current()) return
      const input = form.querySelector<HTMLInputElement>('input[name="token"]')
      if (!token || !input) return show('expired')
      const page = pageOfSlidePath(
        frame.closest<HTMLElement>('.viewer')?.dataset.currentSlide,
      )
      const action = new URL(launch.action)
      if (page !== null) action.searchParams.set('page', String(page))
      form.action = action.href
      input.value = token
      form.submit()
      started = Date.now()
      launchTimes.set(form, started)
      show(null)
    } finally {
      reloading = false
    }
  }
  const resume = () => {
    if (!current() || reloading || document.visibilityState !== 'visible')
      return
    const elapsed = Date.now() - started
    if (!shouldRenewPreview(elapsed)) return
    reloading = true
    if (renewal) void refresh(renewal)
    else location.reload()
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
      event.data.reason === 'expired' || Date.now() - started > FRAME_SESSION_MS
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
  return () => {
    disposed = true
    listeners.abort()
  }
}
