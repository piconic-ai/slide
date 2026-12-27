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
  const show = (page: number, count: unknown) => {
    const path = page === 1 ? deck : deck + '/' + page
    const total =
      typeof count === 'number' &&
      Number.isInteger(count) &&
      count >= page &&
      count <= MAX_PAGE
        ? String(count)
        : undefined
    const totalChanged = viewer.dataset.slideTotal !== total
    if (total === undefined) delete viewer.dataset.slideTotal
    else viewer.dataset.slideTotal = total
    if (viewer.dataset.currentSlide === path) {
      if (totalChanged) viewer.dispatchEvent(new Event('viewer-page-changed'))
      return
    }
    viewer.dataset.currentSlide = path
    for (const link of viewer.querySelectorAll<HTMLAnchorElement>(
      'a[data-slide-return]',
    ))
      updateReturn(link, path)
    const pageUrl = new URL(path + location.search, location.href)
    for (const link of viewer.ownerDocument.querySelectorAll<HTMLAnchorElement>(
      '[data-language-links] a[hreflang]',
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
    show(page, event.data.total)
  }
  const ask = () =>
    frame.contentWindow?.postMessage({ type: 'slide:page-request' }, origin)
  // Leaving an entry the page pushed (vertical reading) for one a frame
  // navigation made, WebKit restores the address the viewer had before it
  // followed the frame; the frame still shows the same page, so the address
  // follows it again.
  const restoreAddress = () => {
    const path = viewer.dataset.currentSlide
    const here = location.pathname
    if (away || !path || here === path) return
    if (here !== deck && !here.startsWith(deck + '/')) return
    try {
      history.replaceState(history.state, '', path + location.search)
    } catch {
      // Browsers may rate-limit address changes.
    }
  }
  const listeners = new AbortController()
  const options = { signal: listeners.signal }
  window.addEventListener('message', receive, options)
  window.addEventListener('popstate', restoreAddress, options)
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
  const total = parsePage(frame.dataset.earlyTotal ?? '')
  delete frame.dataset.earlyTotal
  if (early !== null) show(early, total)
  ask()
  return () => listeners.abort()
}
