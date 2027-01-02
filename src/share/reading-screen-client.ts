import type { ReadingHistoryPort } from './reading-history'
import type { ReadingScreen } from './reading-screen'

export function createReadingScreenEffects(ports: {
  observe(): (() => void) | undefined
  resetScroll(): void
  setSources(sources: string[]): void
  setOpenClass(open: boolean): void
  observeFullscreen(): (() => void) | undefined
  setFullscreenClass(on: boolean): void
  holdAtEdges(ground: 'stage' | 'page'): void
  focus(target: 'back' | 'trigger' | 'fullscreen-menu'): void
}) {
  let unsubscribe: (() => void) | undefined
  let current: ReadingScreen['kind'] = 'viewer'
  return {
    apply(screen: ReadingScreen) {
      unsubscribe?.()
      unsubscribe = undefined
      const previous = current
      current = screen.kind
      if (screen.kind === 'vertical') {
        if (previous === 'fullscreen') ports.setFullscreenClass(false)
        unsubscribe = ports.observe()
        ports.resetScroll()
        ports.setOpenClass(true)
        // Not the grey that its pages lie on, which Safari finds at the lower edge.
        ports.holdAtEdges('page')
        ports.focus('back')
        return
      }
      ports.setSources([])
      ports.setOpenClass(false)
      if (screen.kind === 'fullscreen') {
        unsubscribe = ports.observeFullscreen()
        ports.setFullscreenClass(true)
        ports.holdAtEdges('stage')
        ports.focus('fullscreen-menu')
      } else {
        ports.setFullscreenClass(false)
        if (previous === 'fullscreen') ports.holdAtEdges('page')
        ports.focus('trigger')
      }
    },
    dispose() {
      unsubscribe?.()
      unsubscribe = undefined
      if (current === 'fullscreen') ports.holdAtEdges('page')
      current = 'viewer'
      ports.setOpenClass(false)
      ports.setFullscreenClass(false)
    },
  }
}

export function createReadingHistoryPort(win: Window): ReadingHistoryPort {
  // The entry keeps what the page put in the state, such as the mark that
  // keeps the router from loading the page again when the reader goes back.
  const carried = (state: { reading: string }) => {
    const current: unknown = win.history.state
    return {
      ...(typeof current === 'object' && current !== null ? current : {}),
      ...state,
    }
  }
  return {
    push(state) {
      try {
        // Behind the screen the page may be moved to the notes of a page that is turned
        // to (F48-AC162). As one goes back the browser would put it to where it was. From
        // now on page-entries-client.ts keeps its place instead, also when it is left.
        win.history.scrollRestoration = 'manual'
        win.history.pushState(carried(state), '')
        return true
      } catch {
        return false
      }
    },
    replace(state) {
      try {
        win.history.replaceState(carried(state), '')
      } catch {
        // Reading can still switch modes when the browser denies history access.
      }
    },
    back: () => win.history.back(),
    after(delay, callback) {
      const timer = win.setTimeout(callback, delay)
      return () => win.clearTimeout(timer)
    },
    subscribe(listener) {
      win.addEventListener('popstate', listener)
      return () => win.removeEventListener('popstate', listener)
    },
  }
}
