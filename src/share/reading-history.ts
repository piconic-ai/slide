import type { ReadingAction, ReadingScreen } from './reading-screen'

export type ReadingHistoryPort = {
  push(state: { reading: 'vertical' }): void
  back(): void
  subscribe(listener: () => void): () => void
}

export function createReadingHistory(
  port: ReadingHistoryPort,
  screen: () => ReadingScreen,
  dispatch: (action: ReadingAction) => void,
) {
  const dispose = port.subscribe(() => {
    if (screen().kind !== 'viewer') dispatch({ kind: 'back' })
  })
  return {
    open() {
      if (screen().kind !== 'viewer') return
      port.push({ reading: 'vertical' })
      dispatch({ kind: 'open-vertical' })
    },
    back() {
      if (screen().kind !== 'viewer') port.back()
    },
    dispose,
  }
}
