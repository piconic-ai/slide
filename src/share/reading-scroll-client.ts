import { pageNavLabel } from './page-nav'
import { readingPageSources } from './reading-geometry'
import { observeReadingPages } from './reading-pages-client'
import { createReadingScrollLabel, currentReadingPage } from './reading-scroll'
import { readingWindow } from './reading-window'

export function observeReadingScroll(
  pages: HTMLElement,
  getTotal: () => number | null,
  setLabel: (label: string) => void,
  updateWindow?: () => void,
) {
  const label = createReadingScrollLabel<number>({
    show(page) {
      const total = getTotal()
      setLabel(
        pageNavLabel(
          total === null
            ? { kind: 'page', page }
            : { kind: 'seek', page, total },
          true,
        ),
      )
    },
    hide: () => setLabel(''),
    schedule: (callback, delay) => window.setTimeout(callback, delay),
    cancel: (timer) => window.clearTimeout(timer),
  })
  const scroll = () => {
    updateWindow?.()
    const tops = Array.from(
      pages.querySelectorAll('.reading-page'),
      (box) => box.getBoundingClientRect().top,
    )
    const atBottom =
      pages.scrollTop + pages.clientHeight >= pages.scrollHeight - 1
    label.scrolled(
      currentReadingPage(tops, pages.getBoundingClientRect().top, atBottom),
    )
  }
  pages.addEventListener('scroll', scroll, { passive: true })
  return () => {
    pages.removeEventListener('scroll', scroll)
    label.dispose()
  }
}

export function observeReadingColumn(
  pages: HTMLElement,
  {
    setSources,
    setLabel,
    setMounted,
  }: {
    setSources(sources: string[]): void
    setLabel(label: string): void
    setMounted(range: ReturnType<typeof readingWindow>): void
  },
): () => void {
  let total: number | null = null
  let count = 0
  let mounted: ReturnType<typeof readingWindow> = null
  const updateWindow = () => {
    const box = pages.querySelector('.reading-page')
    if (!box) return
    const next = readingWindow({
      count,
      scrollTop: pages.scrollTop,
      viewportHeight: pages.clientHeight,
      stride:
        box.getBoundingClientRect().height +
        Number.parseFloat(getComputedStyle(box).marginBottom),
    })
    if (mounted?.first === next?.first && mounted?.last === next?.last) return
    mounted = next
    setMounted(next)
  }
  const stopPages = observeReadingPages(pages, (deck) => {
    total = deck.total
    // A deck with no total and no end signal shows page one only (open item F).
    count = deck.count ?? 1
    setSources(readingPageSources(deck.url, count))
    updateWindow()
  })
  const resize = new ResizeObserver(updateWindow)
  resize.observe(pages)
  const stopScroll = observeReadingScroll(
    pages,
    () => total,
    setLabel,
    updateWindow,
  )
  return () => {
    stopScroll()
    resize.disconnect()
    stopPages?.()
    if (mounted !== null) setMounted(null)
    setLabel('')
  }
}
