'use client'

import { createSignal, onMount, onCleanup } from '@barefootjs/client'
import { deleteStickyNote } from '../src/sticky-notes/delete-client'
import type { Lang } from '../src/site/i18n'
import { pendingDeletes } from '../src/sticky-notes/undo-store'
import { stickyText } from '../src/sticky-notes/viewer-text'

export function NoteUndoToast(props: { lang: Lang }) {
  const t = stickyText[props.lang]
  const [id, setId] = createSignal('')
  const [failed, setFailed] = createSignal(false)
  let unsubscribe: (() => void) | undefined
  let toast: HTMLElement | undefined
  onMount(() => {
    if (typeof window === 'undefined') return
    const store = pendingDeletes(deleteStickyNote)
    function fullscreen() {
      if (!toast) return
      if (document.fullscreenElement && (id() || failed())) {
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
  })
  onCleanup(() => unsubscribe?.())
  return (
    <div
      ref={(element: HTMLElement) => {
        toast = element
      }}
      className="note-undo-toast"
      role="status"
      aria-live="polite"
      hidden={!id() && !failed()}
    >
      <span hidden={!failed()}>{t.deleteFailed}</span>
      <span hidden={!id()}>{t.noteDeleted}</span>
      <button
        type="button"
        hidden={!id()}
        onClick={() => pendingDeletes(deleteStickyNote).undo(id())}
      >
        {t.undo}
      </button>
    </div>
  )
}
