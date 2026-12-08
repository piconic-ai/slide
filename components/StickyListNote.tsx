'use client'

import { createSignal, onCleanup, onMount } from '@barefootjs/client'
import type { Lang } from '../src/site/i18n'
import { writeCardMemo } from '../src/sticky-notes/end-card-client'
import { listText } from '../src/sticky-notes/list-text'
import type { StickyColor } from '../src/sticky-notes/note-rules'
import { createListNoteController } from '../src/sticky-notes/list-note-controller'
import { stickyText } from '../src/sticky-notes/viewer-text'
import { NoteCard } from './NoteCard'

interface Props {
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
  let root: HTMLElement | undefined
  const controller = createListNoteController<number>(
    { id: props.id, note: props.note, color: props.color },
    props.lang,
    {
      schedule: (callback, delay) => window.setTimeout(callback, delay),
      cancel: (timer) => window.clearTimeout(timer),
      patch: (action, options) =>
        writeCardMemo('', action, fetch, undefined, options),
      path: () => location.pathname + location.search,
      assign: (path) => location.assign(path),
      open,
      setOpen,
      memo,
      setMemo,
      color,
      setGone,
      setStatus,
      setError,
      setColor(selected) {
        root
          ?.closest('.note-entry')
          ?.classList.replace('note-' + color(), 'note-' + selected)
        setColor(selected)
      },
      focusMemo: () =>
        queueMicrotask(() => {
          const field = root?.querySelector('textarea')
          if (field) {
            field.value = memo()
            field.focus()
          }
        }),
      focusTrigger: () =>
        queueMicrotask(() =>
          root?.querySelector<HTMLButtonElement>('.note-memo')?.focus(),
        ),
    },
  )
  let disconnect: (() => void) | undefined
  onMount(() => {
    if (typeof window !== 'undefined')
      disconnect = controller.listen(window, document)
  })
  onCleanup(() => disconnect?.())

  return (
    <div
      className="list-note"
      ref={(element: HTMLElement) => {
        root = element
      }}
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
          palette={t.palette}
          colorNames={t.colors}
          status={status()}
          error={error()}
          closeLabel={t.close}
          closeClass=""
          onMemoInput={(event: Event) =>
            controller.input((event.target as HTMLTextAreaElement).value)
          }
          onMemoBlur={controller.flush}
          onColor={(_: Event, selected: StickyColor) =>
            controller.choose(selected)
          }
          onClose={controller.close}
        />
      </div>
      <span role="alert" hidden={open()}>
        {error()}
      </span>
    </div>
  )
}
