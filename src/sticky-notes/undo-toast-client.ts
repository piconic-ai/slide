import { hearSaid, type NoteSaid } from './note-said-client'
import type { pendingDeletes } from './undo-store'

export function createUndoToast(
  storeForPage: () => ReturnType<typeof pendingDeletes>,
  element: () => HTMLElement | undefined,
  show: {
    /** The note that can be had back; empty for none. */
    id(value: string): void
    failed(value: boolean): void
    said(what: NoteSaid | null): void
  },
) {
  let stop: (() => void) | undefined
  return {
    connect() {
      if (typeof window === 'undefined') return
      const store = storeForPage()
      let said: NoteSaid | null = null
      const isShown = () =>
        said !== null || store.getPending().length > 0 || store.failed()
      function fullscreen() {
        const toast = element()
        if (!toast) return
        if (document.fullscreenElement && isShown()) {
          toast.popover = 'manual'
          if (!toast.matches(':popover-open')) toast.showPopover()
        } else toast.removeAttribute('popover')
      }
      function update() {
        show.id(store.getPending().at(-1)?.id ?? '')
        show.failed(store.failed())
        fullscreen()
      }
      const unsubscribe = store.subscribe(update)
      const deafen = hearSaid((what) => {
        said = what
        show.said(what)
        fullscreen()
      })
      document.addEventListener('fullscreenchange', fullscreen)
      stop = () => {
        unsubscribe()
        deafen()
        document.removeEventListener('fullscreenchange', fullscreen)
      }
      update()
    },
    disconnect() {
      stop?.()
    },
    undo(id: string) {
      storeForPage().undo(id)
    },
  }
}
