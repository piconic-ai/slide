'use client'

import { createSignal, onCleanup, onMount } from '@barefootjs/client'
import { buildCopyText } from '../src/sticky-notes/copy-text'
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
    return buildCopyText({
      lang: props.lang,
      title: props.title,
      page: props.page,
      url: new URL(props.url, location.origin).href,
      memo: memo(),
    })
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
        className={memo() ? 'note-memo' : 'note-memo note-muted'}
        aria-label={list.editMemo + ': ' + (memo() || list.noMemo)}
        hidden={open()}
        onClick={controller.show}
      >
        {memo() || list.noMemo}
      </button>
      <div hidden={!open()}>
        <NoteCard
          name={'list-color-' + props.id}
          color={color()}
          disabled={gone()}
          memoLabel={t.memoLabel}
          placeholder={t.placeholder}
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
          onClose={controller.close}
        />
      </div>
      <span role="alert" hidden={open()}>
        {error()}
      </span>
    </div>
  )
}
