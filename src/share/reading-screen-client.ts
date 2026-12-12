import type { ReadingHistoryPort } from './reading-history'
import type { ReadingScreen } from './reading-screen'

export function createReadingScreenEffects(ports: {
  observe(): (() => void) | undefined
  resetScroll(): void
  setSources(sources: string[]): void
  setOpenClass(open: boolean): void
  focus(target: 'back' | 'trigger'): void
}) {
  let unsubscribe: (() => void) | undefined
  return {
    apply(screen: ReadingScreen) {
      const open = screen.kind === 'vertical'
      unsubscribe?.()
      if (open) {
        unsubscribe = ports.observe()
        ports.resetScroll()
      } else {
        unsubscribe = undefined
        ports.setSources([])
      }
      ports.setOpenClass(open)
      ports.focus(open ? 'back' : 'trigger')
    },
    dispose() {
      unsubscribe?.()
      unsubscribe = undefined
      ports.setOpenClass(false)
    },
  }
}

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
