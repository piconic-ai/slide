import type { ReadingAction, ReadingScreen } from './reading-screen'

type ReadingMode = 'vertical' | 'fullscreen'

export type ReadingHistoryPort = {
  push(state: { reading: ReadingMode }): boolean
  replace(state: { reading: ReadingMode }): void
  back(): void
  subscribe(listener: () => void): () => void
}

export function createReadingHistory(
  port: ReadingHistoryPort,
  screen: () => ReadingScreen,
  dispatch: (action: ReadingAction) => void,
) {
  let navigation:
    | { kind: 'idle' }
    | { kind: 'leaving' }
    | { kind: 'without-entry' } = { kind: 'idle' }
  const dispose = port.subscribe(() => {
    navigation = { kind: 'idle' }
    if (screen().kind !== 'viewer') dispatch({ kind: 'back' })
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
      navigation = { kind: 'leaving' }
      port.back()
    },
    dispose,
  }
}
