import { pageNavLabel } from './page-nav'
import { readingPageSources } from './reading-geometry'
import { observeReadingPages } from './reading-pages-client'
import { createReadingScrollLabel, currentReadingPage } from './reading-scroll'

export function observeReadingScroll(
  pages: HTMLElement,
  getTotal: () => number | null,
  setLabel: (label: string) => void,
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
  }: {
    setSources(sources: string[]): void
    setLabel(label: string): void
  },
): () => void {
  let total: number | null = null
  const stopPages = observeReadingPages(pages, (deck) => {
    total = deck.total
    // A deck with no total and no end signal shows page one only (open item F).
    setSources(readingPageSources(deck.url, deck.count ?? 1))
  })
  const stopScroll = observeReadingScroll(pages, () => total, setLabel)
  return () => {
    stopScroll()
    stopPages?.()
    setLabel('')
  }
}
