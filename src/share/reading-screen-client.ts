import type { ReadingHistoryPort } from './reading-history'

export function createReadingHistoryPort(win: Window): ReadingHistoryPort {
  return {
    push(state) {
      try {
        win.history.pushState(state, '')
        return true
      } catch {
        return false
      }
    },
    back: () => win.history.back(),
    subscribe(listener) {
      win.addEventListener('popstate', listener)
      return () => win.removeEventListener('popstate', listener)
    },
  }
}
