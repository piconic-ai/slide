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
  onMount(() => {
    if (typeof window === 'undefined') return
    const store = pendingDeletes(deleteStickyNote)
    function update() {
      setId(store.getPending().at(-1)?.id ?? '')
      setFailed(store.failed())
    }
    unsubscribe = store.subscribe(update)
    update()
  })
  onCleanup(() => unsubscribe?.())
  return (
    <div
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
