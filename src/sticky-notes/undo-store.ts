import type { deleteStickyNote } from './delete-client'
import { createPendingDeletes } from './pending-delete'

function createUndoStore(commit: typeof deleteStickyNote) {
  const failureListeners = new Set<() => void>()
  let failureTimer: number | undefined
  const pending = createPendingDeletes({
    delayMs: 5000,
    schedule: (run, delay) => window.setTimeout(run, delay),
    cancel: (timer: number) => window.clearTimeout(timer),
    commit,
    onFailure() {
      window.clearTimeout(failureTimer)
      failureTimer = window.setTimeout(() => {
        failureTimer = undefined
        for (const listener of failureListeners) listener()
      }, 4000)
      // The pending controller also notifies subscribers after a failure.
    },
  })
  const flush = () => void pending.commitAll({ keepalive: true })
  window.addEventListener('pagehide', flush)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush()
  })
  return {
    ...pending,
    failed: () => failureTimer !== undefined,
    subscribe(listener: (committedId?: string) => void) {
      failureListeners.add(listener)
      const unsubscribe = pending.subscribe(listener)
      return () => {
        failureListeners.delete(listener)
        unsubscribe()
      }
    },
  }
}

declare global {
  interface Window {
    slideStickyUndo?: ReturnType<typeof createUndoStore>
  }
}

export function pendingDeletes(commit: typeof deleteStickyNote) {
  return (window.slideStickyUndo ??= createUndoStore(commit))
}
