'use client'

import { createSignal, onMount, onCleanup } from '@barefootjs/client'
import type { Lang } from '../src/site/i18n'
import { deleteStickyNote } from '../src/sticky-notes/delete-client'
import { hearSaid, type NoteSaid } from '../src/sticky-notes/note-said-client'
import { pendingDeletes } from '../src/sticky-notes/undo-store'
import { createUndoToast } from '../src/sticky-notes/undo-toast-client'
import { stickyText } from '../src/sticky-notes/viewer-text'

/**
 * What came of the last things that a reader did with their notes, at the foot of the
 * page (F48-AC146), where a note that they deleted can be had back (F48-AC119).
 */
export function NoteUndoToast(props: { lang: Lang }) {
  const t = stickyText[props.lang]
  const [id, setId] = createSignal('')
  const [failed, setFailed] = createSignal(false)
  const [said, setSaid] = createSignal<NoteSaid | null>(null)
  const words = () => {
    const now = said()
    return now ? t[now] : ''
  }
  let toast: HTMLElement | undefined
  const feedback = createUndoToast(
    () => pendingDeletes(deleteStickyNote),
    () => toast,
    setId,
    setFailed,
  )
  let deafen: (() => void) | undefined
  onMount(() => {
    feedback.connect()
    deafen = hearSaid(setSaid)
  })
  onCleanup(() => {
    feedback.disconnect()
    deafen?.()
  })
  return (
    <div
      ref={(element: HTMLElement) => {
        toast = element
      }}
      className="note-undo-toast"
      role="status"
      aria-live="polite"
      hidden={!id() && !failed() && !said()}
    >
      <span hidden={!said()}>{words()}</span>
      <span hidden={!failed()}>{t.deleteFailed}</span>
      <span hidden={!id()}>{t.noteDeleted}</span>
      <button type="button" hidden={!id()} onClick={() => feedback.undo(id())}>
        {t.undo}
      </button>
    </div>
  )
}
