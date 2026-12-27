'use client'

import { createSignal, onCleanup, onMount } from '@barefootjs/client'
import { pendingDeletes } from '../src/sticky-notes/undo-store'
import { listCopyText } from '../src/sticky-notes/copy-text'
import { deleteStickyNote } from '../src/sticky-notes/delete-client'
import type { Lang } from '../src/site/i18n'
import { listText } from '../src/sticky-notes/list-text'
import { noteLength, type StickyColor } from '../src/sticky-notes/note-rules'
import { writeCardMemo } from '../src/sticky-notes/end-card-client'
import { bindListNote } from '../src/sticky-notes/list-note-controller'
import { stickyText } from '../src/sticky-notes/viewer-text'
import { NoteCard } from './NoteCard'

interface Props {
  title: string
  page: number | null
  /** What the copied text names, and where the note is on its slides. */
  url: string
  path: string
  id: string
  note: string
  color: StickyColor
  lang: Lang
}

export function StickyListNote(props: Props) {
  const t = stickyText[props.lang]
  const list = listText[props.lang]
  const [open, setOpen] = createSignal(false)
  const [memo, setMemo] = createSignal(props.note)
  // What the list shows. It waits until the memo has been written, so that nothing
  // under it moves while it grows.
  const [shown, setShown] = createSignal(props.note)
  const [color, setColor] = createSignal(props.color)
  const [status, setStatus] = createSignal('')
  const [error, setError] = createSignal('')
  const [gone, setGone] = createSignal(false)
  function copyText() {
    // Read each prop by name (see ViewerStickyNote): `props` passed whole
    // leaves title, page and url out of what the browser receives.
    return listCopyText(
      {
        lang: props.lang,
        title: props.title,
        page: props.page,
        url: props.url,
      },
      memo(),
      location.origin,
    )
  }
  const controller = bindListNote(
    props,
    {
      open,
      setOpen: (value: boolean) => {
        if (!value) setShown(memo())
        setOpen(value)
      },
      memo,
      setMemo,
      color,
      setColor,
      setGone,
      setStatus,
      setError,
    },
    writeCardMemo,
  )
  let disconnect: (() => void) | undefined
  onMount(() => {
    disconnect = controller.connect()
  })
  onCleanup(() => disconnect?.())

  return (
    <div
      className="list-note"
      ref={controller.rootRef}
      onKeyDown={controller.key}
    >
      <button
        type="button"
        className={shown() ? 'note-memo' : 'note-memo note-muted'}
        aria-label={list.editMemo + ': ' + (shown() || list.noMemo)}
        onClick={controller.show}
      >
        <span>{shown() || list.noMemo}</span>
      </button>
      <NoteCard
        name={'list-color-' + props.id}
        color={color()}
        disabled={gone()}
        memoLabel={t.memoLabel}
        placeholder={t.placeholder}
        editor={
          open()
            ? { mode: 'editing' }
            : {
                mode: 'preview',
                editLabel: list.editText,
                onEdit: controller.show,
                page: {
                  label: props.page === null ? list.openSlides : list.openPage,
                  href: props.path,
                },
              }
        }
        hasNote={true}
        menuLabels={t}
        copyText={copyText}
        palette={t.palette}
        colorNames={t.colors}
        memoLength={noteLength(memo())}
        status={status()}
        error={error()}
        closeLabel={t.close}
        closeClass=""
        hideClose
        onMemoInput={controller.memoInput}
        onMemoBlur={controller.flush}
        onColor={controller.selectColor}
        onMenuLift={controller.placeMenu}
        onDelete={() =>
          controller.remove(pendingDeletes(deleteStickyNote).remove)
        }
        onClose={controller.close}
      />
    </div>
  )
}
