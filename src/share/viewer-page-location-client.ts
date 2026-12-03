import { isLang, langHref } from '../site/i18n'
import { MAX_PAGE, parsePage } from './path'

/** Keep a normal confirmation link usable before its own control hydrates. */
function updateReturn(link: HTMLAnchorElement, path: string) {
  const url = new URL(link.dataset.muteHref ?? link.href, location.href)
  url.searchParams.set('slide', path)
  const href = url.pathname + url.search
  if (link.hasAttribute('data-mute-href')) link.dataset.muteHref = href
  if (link.dataset.muted !== 'true') link.href = href
}

/** The frame reports one page for history, confirmations and the sharing menu. */
export function trackViewerPage(viewer: HTMLElement, frame: HTMLIFrameElement) {
  const deck = frame.dataset.share
  if (!deck) return
  const origin = new URL(frame.dataset.origin ?? frame.src).origin
  let away = false
  const show = (page: number) => {
    const path = page === 1 ? deck : deck + '/' + page
    if (viewer.dataset.currentSlide === path) return
    viewer.dataset.currentSlide = path
    for (const link of viewer.querySelectorAll<HTMLAnchorElement>(
      'a[data-slide-return]',
    ))
      updateReturn(link, path)
    const pageUrl = new URL(path + location.search, location.href)
    for (const link of viewer.ownerDocument.querySelectorAll<HTMLAnchorElement>(
      '.site-footer a[hreflang]',
    )) {
      if (isLang(link.hreflang)) link.href = langHref(pageUrl, link.hreflang)
    }
    viewer.dispatchEvent(new Event('viewer-page-changed'))
    if (location.pathname === path) return
    try {
      history.replaceState(history.state, '', path + location.search)
    } catch {
      // Browsers may rate-limit address changes while the reader turns pages.
    }
  }
  const receive = (event: MessageEvent) => {
    if (
      away ||
      !frame.isConnected ||
      event.source !== frame.contentWindow ||
      event.origin !== origin ||
      new URL(frame.dataset.origin ?? frame.src).origin !== origin ||
      frame.dataset.share !== deck
    )
      return
    const page = event.data?.page
    if (
      event.data?.type !== 'slide:page' ||
      !Number.isInteger(page) ||
      page < 1 ||
      page > MAX_PAGE
    )
      return
    show(page)
  }
  const ask = () =>
    frame.contentWindow?.postMessage({ type: 'slide:page-request' }, origin)
  const listeners = new AbortController()
  const options = { signal: listeners.signal }
  window.addEventListener('message', receive, options)
  window.addEventListener(
    'pagehide',
    () => {
      away = true
    },
    options,
  )
  window.addEventListener(
    'pageshow',
    (event) => {
      away = false
      if (event.persisted && frame.isConnected) ask()
    },
    options,
  )
  // The fixed entry script can hear a one-off report before this module loads.
  frame.dataset.viewerPageListening = ''
  const early = parsePage(frame.dataset.earlyPage ?? '')
  delete frame.dataset.earlyPage
  if (early !== null) show(early)
  ask()
  return () => listeners.abort()
}
