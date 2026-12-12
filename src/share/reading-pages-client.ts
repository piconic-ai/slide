import {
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

export function observeReadingPages(
  pages: HTMLElement,
  update: (deck: { url: string; count: number | null }) => void,
) {
  const viewer = pages.closest<HTMLElement>('.viewer')
  const deck = viewer?.querySelector<HTMLIFrameElement>('iframe#deck')
  if (!viewer || !deck) return
  const url = readingDeckUrl({ src: deck.src, origin: deck.dataset.origin })
  const origin = new URL(url).origin
  let reported: number | null = null
  let previous: number | null | undefined
  const refresh = () => {
    const count = readingTotal(
      readingPageCount(viewer.dataset.slideTotal),
      reported,
    )
    if (count === previous) return
    previous = count
    update({ url, count })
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
    const frames = pages.querySelectorAll<HTMLIFrameElement>(
      'iframe.reading-frame',
    )
    for (const frame of frames) {
      const source = frame.contentWindow
      if (!source || source !== event.source) continue
      source.postMessage(VERTICAL_READING_MESSAGE, origin)
      const { total, page } = event.data
      if (
        frame === frames[0] &&
        Number.isInteger(total) &&
        total >= page &&
        total <= MAX_PAGE
      ) {
        reported = total
        refresh()
      }
      break
    }
  }
  viewer.addEventListener('viewer-page-changed', refresh)
  window.addEventListener('message', receive)
  refresh()
  return () => {
    resize.disconnect()
    viewer.removeEventListener('viewer-page-changed', refresh)
    window.removeEventListener('message', receive)
  }
}
