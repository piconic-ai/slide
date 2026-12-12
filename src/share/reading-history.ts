import type { ReadingAction, ReadingScreen } from './reading-screen'

type ReadingMode = 'vertical' | 'fullscreen'

export const LEAVE_FALLBACK_MS = 300

export type ReadingHistoryPort = {
  push(state: { reading: ReadingMode }): boolean
  replace(state: { reading: ReadingMode }): void
  back(): void
  after(delay: number, callback: () => void): () => void
  subscribe(listener: () => void): () => void
}

export function createReadingHistory(
  port: ReadingHistoryPort,
  screen: () => ReadingScreen,
  dispatch: (action: ReadingAction) => void,
) {
  let navigation:
    | { kind: 'idle' }
    | { kind: 'leaving'; cancel: () => void }
    | { kind: 'without-entry' } = { kind: 'idle' }
  function finishBack() {
    navigation = { kind: 'idle' }
    if (screen().kind !== 'viewer') dispatch({ kind: 'back' })
  }
  const unsubscribe = port.subscribe(() => {
    if (navigation.kind === 'leaving') navigation.cancel()
    finishBack()
  })
  return {
    open() {
      if (screen().kind !== 'viewer') return
      navigation = port.push({ reading: 'vertical' })
        ? { kind: 'idle' }
        : { kind: 'without-entry' }
      dispatch({ kind: 'open-vertical' })
    },
    switchTo(target: ReadingMode) {
      const current = screen().kind
      if (current === 'viewer' || current === target) return
      port.replace({ reading: target })
      dispatch({
        kind: target === 'fullscreen' ? 'open-fullscreen' : 'open-vertical',
      })
    },
    back() {
      if (screen().kind === 'viewer' || navigation.kind === 'leaving') return
      if (navigation.kind === 'without-entry') {
        dispatch({ kind: 'back' })
        return
      }
      navigation = {
        kind: 'leaving',
        cancel: port.after(LEAVE_FALLBACK_MS, finishBack),
      }
      port.back()
    },
    dispose() {
      if (navigation.kind === 'leaving') navigation.cancel()
      unsubscribe()
    },
  }
}
