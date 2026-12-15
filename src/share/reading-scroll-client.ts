import { pageNavLabel } from './page-nav'
import { readingPageSources } from './reading-geometry'
import { observeReadingPages } from './reading-pages-client'
import { createReadingScrollLabel, currentReadingPage } from './reading-scroll'
import { readingWindow, retainReadingFrames } from './reading-window'
import type { ReadingTranslationPosition } from './viewer-translation-events'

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
    onPosition,
  }: {
    setSources(sources: string[]): void
    setLabel(label: string): void
    setMounted(pages: readonly number[] | null): void
    onPosition?(detail: ReadingTranslationPosition): void
  },
): () => void {
  let total: number | null = null
  let count = 0
  let retained: readonly number[] = []
  const updateWindow = () => {
    const box = pages.querySelector('.reading-page')
    if (!box) return
    const bounds = box.getBoundingClientRect()
    const input = {
      count,
      scrollTop: pages.scrollTop,
      viewportHeight: pages.clientHeight,
      stride:
        bounds.height + Number.parseFloat(getComputedStyle(box).marginBottom),
    }
    const next = readingWindow(input)
    if (!next) return
    // Measure from the first box, including any space above it in the column.
    onPosition?.({
      ...input,
      scrollTop: pages.getBoundingClientRect().top - bounds.top,
      range: next,
    })
    const frames = retainReadingFrames(
      retained.filter((page) => page <= count),
      next,
    )
    if (
      frames.length === retained.length &&
      frames.every((page, index) => page === retained[index])
    )
      return
    retained = frames
    setMounted(frames)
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
    if (retained.length) {
      retained = []
      setMounted(null)
    }
    setLabel('')
  }
}
