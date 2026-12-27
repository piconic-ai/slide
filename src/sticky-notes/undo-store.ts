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
  const gone = new Set<string>()
  pending.subscribe((committedId) => {
    if (committedId) gone.add(committedId)
  })
  const flush = () => void pending.commitAll()
  window.addEventListener('pagehide', flush)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush()
  })
  return {
    ...pending,
    failed: () => failureTimer !== undefined,
    /** Whether a note is not to be seen: it is being deleted, or was. */
    isRemoved: (id: string) => pending.isPending(id) || gone.has(id),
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

/**
 * Tells a row that shows a note when it goes and when it comes back. It may have been
 * deleted from another page that this document showed before.
 */
export function watchRemoval(
  store: Pick<ReturnType<typeof createUndoStore>, 'isRemoved' | 'subscribe'>,
  id: string,
  show: (isRemoved: boolean) => void,
) {
  let removed = false
  const update = () => {
    if (store.isRemoved(id) === removed) return
    removed = !removed
    show(removed)
  }
  update()
  return store.subscribe(update)
}
