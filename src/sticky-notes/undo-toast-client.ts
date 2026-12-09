import type { pendingDeletes } from './undo-store'

export function createUndoToast(
  storeForPage: () => ReturnType<typeof pendingDeletes>,
  element: () => HTMLElement | undefined,
  setId: (value: string) => void,
  setFailed: (value: boolean) => void,
) {
  let unsubscribe: (() => void) | undefined
  return {
    connect() {
      if (typeof window === 'undefined') return
      const store = storeForPage()
      function fullscreen() {
        const toast = element()
        if (!toast) return
        if (
          document.fullscreenElement &&
          (store.getPending().length || store.failed())
        ) {
          toast.popover = 'manual'
          if (!toast.matches(':popover-open')) toast.showPopover()
        } else toast.removeAttribute('popover')
      }
      function update() {
        setId(store.getPending().at(-1)?.id ?? '')
        setFailed(store.failed())
        fullscreen()
      }
      const stop = store.subscribe(update)
      document.addEventListener('fullscreenchange', fullscreen)
      unsubscribe = () => {
        stop()
        document.removeEventListener('fullscreenchange', fullscreen)
      }
      update()
    },
    disconnect() {
      unsubscribe?.()
    },
    undo(id: string) {
      storeForPage().undo(id)
    },
  }
}
