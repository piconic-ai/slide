import {
  probedTotal,
  type ProbeReport,
  readingDeckUrl,
  readingPageCount,
  readingScale,
  readingTotal,
} from './reading-geometry'
import { verifyReadingFrames } from './reading-verify-client'
import { MAX_PAGE } from './path'
import { startFlipCount, type FlipReport } from './reading-flip-client'

export const READING_TYPE = 'slide:reading'
export const FLIP_START_DELAY_MS = 1500
export const VERTICAL_READING_MESSAGE = {
  type: READING_TYPE,
  mode: 'vertical',
} as const

type ProbeFrame = Pick<HTMLIFrameElement, 'contentWindow' | 'remove'>
type ReadingDeck = { url: string; count: number | null; total: number | null }

export function openProbeFrame(
  host: HTMLElement,
  src: string,
  like: HTMLIFrameElement,
): ProbeFrame {
  const frame = document.createElement('iframe')
  for (const name of ['sandbox', 'allow', 'referrerpolicy']) {
    const value = like.getAttribute(name)
    if (value !== null) frame.setAttribute(name, value)
  }
  frame.className = 'reading-probe'
  frame.setAttribute('aria-hidden', 'true')
  frame.tabIndex = -1
  frame.inert = true
  frame.title = ''
  if (!like.src && like.dataset.origin) {
    frame.name = 'reading-probe'
    frame.dataset.launchPage = String(MAX_PAGE)
  } else {
    frame.src = src
  }
  return host.appendChild(frame)
}

export function observeReadingPages(
  pages: HTMLElement,
  update: (deck: ReadingDeck) => void,
  probe = openProbeFrame,
  flip = startFlipCount,
  schedule: (callback: () => void, delayMs: number) => () => void = (
    callback,
    delayMs,
  ) => {
    const timer = setTimeout(callback, delayMs)
    return () => clearTimeout(timer)
  },
  verify = verifyReadingFrames,
) {
  const viewer = pages.closest<HTMLElement>('.viewer')
  const deck = viewer?.querySelector<HTMLIFrameElement>('iframe#deck')
  if (!viewer || !deck) return
  const url = readingDeckUrl({ src: deck.src, origin: deck.dataset.origin })
  const origin = new URL(url).origin
  let reported: number | null = null
  let previous: ReadingDeck | undefined
  let probeFrame: ProbeFrame | null | undefined
  let probed: number | null = null
  let flipCount: number | null = null
  let stopFlip: (() => void) | undefined
  let flipSignatures: readonly string[] = []
  let stopVerify: (() => void) | undefined
  let flipStarted = false
  let failed = false
  let cancelPending: (() => void) | undefined
  let disposed = false
  const reports: ProbeReport[] = []
  const stopVerification = () => {
    flipSignatures = []
    stopVerify?.()
    stopVerify = undefined
  }
  const stopCounting = () => {
    stopVerification()
    cancelPending?.()
    cancelPending = undefined
    stopFlip?.()
    stopFlip = undefined
    flipCount = null
  }
  const removeProbe = () => {
    if (!probeFrame) return
    probeFrame.remove()
    probeFrame = null
  }
  const refresh = () => {
    if (disposed) return
    const viewerTotal = readingPageCount(viewer.dataset.slideTotal)
    const total = readingTotal(viewerTotal, reported)
    const count = readingTotal(viewerTotal, reported, probed ?? flipCount)
    if (total !== null) {
      removeProbe()
      stopCounting()
    }
    // A failed count can leave both numbers unchanged.
    pages.toggleAttribute?.('data-probing', count === null && !failed)
    if (count === previous?.count && total === previous.total) return
    previous = { url, count, total }
    update(previous)
  }
  const onFlip = (report: FlipReport) => {
    if (disposed || probed !== null || previous?.total != null) return
    if (report.kind !== 'pages') removeProbe()
    if (report.kind === 'failed') {
      failed = true
      stopVerification()
      flipCount = null
    } else {
      flipSignatures = report.signatures
      flipCount = report.count
    }
    refresh()
  }
  const needsFlip = () =>
    !disposed &&
    !flipStarted &&
    probed === null &&
    reported === null &&
    readingPageCount(viewer.dataset.slideTotal) === null
  const startFlip = () => {
    if (!cancelPending) return
    cancelPending = undefined
    if (!needsFlip() || !pages.parentElement) return
    flipStarted = true
    stopVerify = verify(pages, origin, () => flipSignatures)
    stopFlip = flip(pages.parentElement, { url, origin, like: deck }, onFlip)
  }
  const resize = new ResizeObserver(([entry]) => {
    const width =
      pages.querySelector('.reading-page')?.getBoundingClientRect().width ??
      entry.contentRect.width
    const scale = readingScale(width)
    if (scale !== null)
      pages.style.setProperty('--reading-scale', String(scale))
  })
  resize.observe(pages)
  const handleProbeReport = (page: number, total: unknown) => {
    reports.push({
      page,
      total:
        typeof total === 'number' && Number.isInteger(total) ? total : null,
    })
    probed = probedTotal(MAX_PAGE, reports)
    if (probed !== null) stopCounting()
    refresh()
    if (needsFlip() && !cancelPending && pages.parentElement) {
      cancelPending = schedule(startFlip, FLIP_START_DELAY_MS)
    }
  }
  const receive = (event: MessageEvent) => {
    if (
      event.origin !== origin ||
      event.data?.type !== 'slide:page' ||
      !Number.isInteger(event.data.page) ||
      event.data.page < 1 ||
      event.data.page > MAX_PAGE
    )
      return
    const { page, total } = event.data
    if (event.source && event.source === probeFrame?.contentWindow) {
      handleProbeReport(page, total)
      return
    }
    const frames = pages.querySelectorAll<HTMLIFrameElement>(
      'iframe.reading-frame',
    )
    if (!event.source) return
    const frame = Array.from(frames).find(
      (frame) => frame.contentWindow === event.source,
    )
    if (!frame) return
    frame.contentWindow?.postMessage(VERTICAL_READING_MESSAGE, origin)
    if (Number.isInteger(total) && total >= page && total <= MAX_PAGE)
      reported = total
    refresh()
    if (
      previous?.count === null &&
      probeFrame === undefined &&
      pages.parentElement
    ) {
      probeFrame = probe(pages.parentElement, url + '#' + MAX_PAGE, deck)
    }
  }
  viewer.addEventListener('viewer-page-changed', refresh)
  window.addEventListener('message', receive)
  refresh()
  return () => {
    disposed = true
    pages.removeAttribute?.('data-probing')
    removeProbe()
    stopCounting()
    resize.disconnect()
    viewer.removeEventListener('viewer-page-changed', refresh)
    window.removeEventListener('message', receive)
  }
}
