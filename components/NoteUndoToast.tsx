'use client'

import { createSignal, onMount, onCleanup } from '@barefootjs/client'
import { deleteStickyNote } from '../src/sticky-notes/delete-client'
import type { Lang } from '../src/site/i18n'
import { pendingDeletes } from '../src/sticky-notes/undo-store'
import { createUndoToast } from '../src/sticky-notes/undo-toast-client'
import { stickyText } from '../src/sticky-notes/viewer-text'

export function NoteUndoToast(props: { lang: Lang }) {
  const t = stickyText[props.lang]
  const [id, setId] = createSignal('')
  const [failed, setFailed] = createSignal(false)
  let toast: HTMLElement | undefined
  const feedback = createUndoToast(
    () => pendingDeletes(deleteStickyNote),
    () => toast,
    setId,
    setFailed,
  )
  onMount(feedback.connect)
  onCleanup(feedback.disconnect)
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
      <button type="button" hidden={!id()} onClick={() => feedback.undo(id())}>
        {t.undo}
      </button>
    </div>
  )
}
