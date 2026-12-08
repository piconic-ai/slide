'use client'

import { createSignal, onCleanup, onMount } from '@barefootjs/client'
import type { Lang } from '../src/site/i18n'
import { writeCardMemo } from '../src/sticky-notes/end-card-client'
import { listText } from '../src/sticky-notes/list-text'
import type { StickyColor } from '../src/sticky-notes/note-rules'
import { createViewerNoteSession } from '../src/sticky-notes/viewer-note-controller'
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
  const [saved, setSaved] = createSignal(false)
  const [error, setError] = createSignal('')
  const [gone, setGone] = createSignal(false)
  let editedSinceOpen = false
  let root: HTMLElement | undefined
  const session = createViewerNoteSession<number>(
    null,
    {
      schedule: (callback, delay) => window.setTimeout(callback, delay),
      cancel: (timer) => window.clearTimeout(timer),
      write: (action) =>
        action.kind === 'update'
          ? writeCardMemo('', action, fetch, undefined, { keepalive: true })
          : Promise.resolve({ kind: 'gone' }),
      login: () =>
        location.assign(
          '/login?to=' +
            encodeURIComponent(location.pathname + location.search),
        ),
      saved: () => {},
      feedback(key) {
        setSaved(editedSinceOpen && key === 'savedShort')
        if (key === 'gone') setGone(true)
        if (key === 'error') setError(t.changeError)
        else if (key === 'forbidden') setError(t.changeForbidden)
        else setError(key && key !== 'savedShort' ? t[key] : '')
      },
    },
    { id: props.id, note: props.note, color: props.color },
  )

  function flushHidden() {
    if (document.visibilityState === 'hidden') void session.flush()
  }
  onMount(() => {
    if (typeof window === 'undefined') return
    window.addEventListener('pagehide', session.flush)
    document.addEventListener('visibilitychange', flushHidden)
  })
  onCleanup(() => {
    if (typeof window === 'undefined') return
    window.removeEventListener('pagehide', session.flush)
    document.removeEventListener('visibilitychange', flushHidden)
  })

  function show() {
    editedSinceOpen = false
    setSaved(false)
    setOpen(true)
    queueMicrotask(() => {
      const field = root?.querySelector('textarea')
      if (field) {
        field.value = memo()
        field.focus()
      }
    })
  }
  function close() {
    void session.flush()
    setOpen(false)
    queueMicrotask(() =>
      root?.querySelector<HTMLButtonElement>('.note-memo')?.focus(),
    )
  }
  function input(event: Event) {
    const note = (event.target as HTMLTextAreaElement).value
    setMemo(note)
    editedSinceOpen = true
    session.edit({ note, color: color() })
  }
  function choose(_: Event, selected: StickyColor) {
    // Keep the row in its current group and filter until the list is reloaded.
    const row = root?.closest('.note-entry')
    row?.classList.replace('note-' + color(), 'note-' + selected)
    setColor(selected)
    editedSinceOpen = true
    session.edit({ note: memo(), color: selected })
    void session.flush()
  }
  return (
    <div
      className="list-note"
      ref={(element: HTMLElement) => {
        root = element
      }}
      onKeyDown={(event: KeyboardEvent) => {
        if (open() && event.key === 'Escape' && !event.isComposing) close()
      }}
    >
      <button
        type="button"
        className={memo() ? 'note-memo' : 'note-memo note-muted'}
        aria-label={list.editMemo + ': ' + (memo() || list.noMemo)}
        hidden={open()}
        onClick={show}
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
          status={saved() ? t.savedShort : ''}
          error={error()}
          closeLabel={t.close}
          closeClass=""
          onMemoInput={input}
          onMemoBlur={session.flush}
          onColor={choose}
          onClose={close}
        />
      </div>
      <span role="alert" hidden={open()}>
        {error()}
      </span>
    </div>
  )
}
