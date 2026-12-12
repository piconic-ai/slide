import {
  probedTotal,
  type ProbeReport,
  readingDeckUrl,
  readingPageCount,
  readingScale,
  readingTotal,
} from './reading-geometry'
import { MAX_PAGE } from './path'

export const READING_TYPE = 'slide:reading'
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
  const reports: ProbeReport[] = []
  const removeProbe = () => {
    if (!probeFrame) return
    probeFrame.remove()
    probeFrame = null
  }
  const refresh = () => {
    const viewerTotal = readingPageCount(viewer.dataset.slideTotal)
    const total = readingTotal(viewerTotal, reported)
    const count = readingTotal(viewerTotal, reported, probed)
    if (total !== null) removeProbe()
    if (count === previous?.count && total === previous.total) return
    previous = { url, count, total }
    update(previous)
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
      reports.push({ page, total: Number.isInteger(total) ? total : null })
      probed = probedTotal(MAX_PAGE, reports)
      refresh()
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
    removeProbe()
    resize.disconnect()
    viewer.removeEventListener('viewer-page-changed', refresh)
    window.removeEventListener('message', receive)
  }
}
