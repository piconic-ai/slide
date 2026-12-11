import { pageNavLabel } from './page-nav'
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
    label.scrolled(currentReadingPage(tops, pages.getBoundingClientRect().top))
  }
  pages.addEventListener('scroll', scroll, { passive: true })
  return () => {
    pages.removeEventListener('scroll', scroll)
    label.dispose()
  }
}
