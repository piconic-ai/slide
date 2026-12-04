/** Sharing reads the same verified page as the reader's address and return links. */
export function watchSharePage(
  menu: HTMLElement,
  base: string,
  report: (url: string) => void,
) {
  const viewer = menu.closest<HTMLElement>('.viewer')
  if (!viewer) return
  const update = () => {
    if (viewer.dataset.currentSlide)
      report(new URL(viewer.dataset.currentSlide, base).href)
  }
  viewer.addEventListener('viewer-page-changed', update)
  update()
  return () => viewer.removeEventListener('viewer-page-changed', update)
}
