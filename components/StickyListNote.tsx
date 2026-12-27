'use client'

import { createSignal, onCleanup, onMount } from '@barefootjs/client'
import { pendingDeletes } from '../src/sticky-notes/undo-store'
import { listCopyText } from '../src/sticky-notes/copy-text'
import { deleteStickyNote } from '../src/sticky-notes/delete-client'
import type { Lang } from '../src/site/i18n'
import { listText } from '../src/sticky-notes/list-text'
import {
  noteLength,
  paperClass,
  type StickyColor,
} from '../src/sticky-notes/note-rules'
import { writeCardMemo } from '../src/sticky-notes/end-card-client'
import { bindListNote } from '../src/sticky-notes/list-note-controller'
import { stickyText } from '../src/sticky-notes/viewer-text'
import { NoteCard } from './NoteCard'

interface Props {
  title: string
  page: number | null
  url: string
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
      setOpen,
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
        className={paperClass(memo())}
        aria-label={list.editMemo + ': ' + (memo() || list.noMemo)}
        hidden={open()}
        onClick={controller.show}
      >
        <span>{memo() || list.noMemo}</span>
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
        onDelete={() =>
          controller.remove(pendingDeletes(deleteStickyNote).remove)
        }
        onClose={controller.close}
      />
    </div>
  )
}
