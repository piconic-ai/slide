import type { ReadingAction, ReadingScreen } from './reading-screen'

export type ReadingHistoryPort = {
  push(state: { reading: 'vertical' }): boolean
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
