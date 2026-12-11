import type { ReadingHistoryPort } from './reading-history'

export function createReadingHistoryPort(win: Window): ReadingHistoryPort {
  return {
    push: (state) => win.history.pushState(state, ''),
    back: () => win.history.back(),
    subscribe(listener) {
      win.addEventListener('popstate', listener)
      return () => win.removeEventListener('popstate', listener)
    },
  }
}
