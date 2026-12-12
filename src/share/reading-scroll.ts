export function currentReadingPage(
  boxTops: readonly number[],
  areaTop: number,
  atBottom: boolean,
): number | null {
  if (atBottom) return boxTops.some(Number.isFinite) ? boxTops.length : null
  let page: number | null = null
  let nearest = Infinity
  for (const [index, top] of boxTops.entries()) {
    const distance = Math.abs(top - areaTop)
    if (distance < nearest) {
      page = index + 1
      nearest = distance
    }
  }
  return page
}

export const READING_LABEL_HIDE_MS = 1200

export function createReadingScrollLabel<Timer>(deps: {
  show(page: number): void
  hide(): void
  schedule(callback: () => void, delay: number): Timer
  cancel(timer: Timer | undefined): void
}) {
  let timer: Timer | undefined
  return {
    scrolled(page: number | null) {
      if (page === null) return
      deps.show(page)
      deps.cancel(timer)
      timer = deps.schedule(deps.hide, READING_LABEL_HIDE_MS)
    },
    dispose() {
      deps.cancel(timer)
    },
  }
}
