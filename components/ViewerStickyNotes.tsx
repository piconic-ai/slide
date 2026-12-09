'use client'

import { createSignal, onMount, onCleanup } from '@barefootjs/client'
import { deleteStickyNote } from '../src/sticky-notes/delete-client'
import { pendingDeletes } from '../src/sticky-notes/undo-store'
import type { Lang } from '../src/site/i18n'
import {
  STICKY_COLORS,
  noteCount,
  noteLength,
} from '../src/sticky-notes/note-rules'
import {
  editBody,
  readViewerNotes,
  type ViewerNote,
} from '../src/sticky-notes/viewer-list'
import { stickyLoginHref } from '../src/sticky-notes/viewer-note'
import { stickyText } from '../src/sticky-notes/viewer-text'

interface ViewerStickyNotesProps {
  lang: Lang
  slide: string
  endpoint: string
}

export function ViewerStickyNotes(props: ViewerStickyNotesProps) {
  const t = stickyText[props.lang]
  const [notes, setNotes] = createSignal<ViewerNote[]>([])
  const [editColor, setEditColor] = createSignal<
    ViewerNote['color'] | undefined
  >(undefined)
  const [editing, setEditing] = createSignal<ViewerNote | null>(null)
  const [status, setStatus] = createSignal('')
  const [busy, setBusy] = createSignal(false)
  const [length, setLength] = createSignal(0)
  let root: HTMLElement | undefined
  let loaded: ViewerNote[] = []
  let unsubscribe: (() => void) | undefined
  function publish() {
    const store = pendingDeletes(deleteStickyNote)
    const visible = loaded.filter((note) => !store.isPending(note.id))
    setNotes(visible)
    const deck = viewer()
    if (
      deck &&
      deck.hasAttribute('data-external-has-note') !== visible.length > 0
    ) {
      deck.toggleAttribute('data-external-has-note', visible.length > 0)
      deck.dispatchEvent(new Event('viewer-sticky-pages-changed'))
    }
    const editor = editing()
    if (editor && store.isPending(editor.id)) setEditing(null)
  }
  let version = 0
  const viewer = () => root?.closest<HTMLElement>('.viewer')
  function login() {
    location.assign(
      stickyLoginHref(viewer()?.dataset.currentSlide ?? props.slide),
    )
  }
  async function refresh(quiet = false) {
    const request = ++version
    try {
      const response = await fetch(props.endpoint, {
        credentials: 'same-origin',
      })
      if (request !== version) return
      if (response.status === 401) return login()
      if (!response.ok) throw Error()
      const list = readViewerNotes(await response.json(), true)
      if (request === version) {
        loaded = list
        publish()
        if (status() === t.loadError) setStatus('')
      }
    } catch {
      if (request === version && !quiet) setStatus(t.loadError)
    }
  }
  const onSaved = () => void refresh(true)
  const editingLabel = () => {
    const note = editing()
    return note ? t.editing(t.noPage) : ''
  }
  const summary = () => root?.querySelector('summary')?.focus()
  function edit(note: ViewerNote) {
    if (busy()) return
    setEditColor(note.color)
    setEditing(note)
    setStatus('')
    const form = root!.querySelector('form')!
    const memo = form.querySelector('textarea')!
    memo.value = note.note
    setLength(noteLength(note.note))
    for (const radio of form.querySelectorAll('input'))
      radio.checked = radio.value === note.color
    memo.focus()
  }
  async function change(
    note: ViewerNote,
    patch?: { note?: string; color?: ViewerNote['color'] },
  ) {
    if (busy()) return
    setBusy(true)
    setStatus('')
    try {
      const response = await fetch(
        '/api/sticky-notes/' + encodeURIComponent(note.id),
        {
          credentials: 'same-origin',
          ...(patch
            ? {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(patch),
              }
            : { method: 'DELETE' }),
        },
      )
      if (response.status === 401) return login()
      const gone = response.status === 404
      if (!response.ok && !gone) {
        setStatus(response.status === 403 ? t.changeForbidden : t.changeError)
        return
      }
      ++version
      loaded = loaded.flatMap((row) =>
        row.id !== note.id
          ? [row]
          : patch && !gone
            ? [{ ...row, ...patch }]
            : [],
      )
      publish()
      if (editing()?.id === note.id) setEditing(null)
      if (!patch) setStatus(t.removed)
      else if (gone) setStatus(t.gone)
      void refresh(true)
      summary()
    } catch {
      setStatus(t.changeError)
    } finally {
      setBusy(false)
    }
  }
  function submit(event: Event) {
    event.preventDefault()
    const note = editing()
    if (!note || busy()) return
    const fields = new FormData(root!.querySelector('form')!)
    const patch = editBody(note, fields.get('note'), fields.get('color'))
    if (!patch.success)
      return setStatus(patch.field === 'note' ? t.tooLong : t.changeError)
    if (!Object.keys(patch.data).length) {
      setStatus('')
      setEditing(null)
      summary()
      return
    }
    void change(note, patch.data)
  }
  onMount(() => {
    unsubscribe = pendingDeletes(deleteStickyNote).subscribe((committedId) => {
      if (committedId) {
        loaded = loaded.filter((note) => note.id !== committedId)
        void refresh(true)
      }
      publish()
    })
    viewer()?.addEventListener('sticky-note-saved', onSaved)
    void refresh()
  })
  onCleanup(() => {
    ++version
    unsubscribe?.()
    viewer()?.removeEventListener('sticky-note-saved', onSaved)
  })
  return (
    <div
      className="viewer-sticky-notes"
      hidden={notes().length === 0 && !status()}
      ref={(el: HTMLElement) => {
        root = el
      }}
    >
      <details hidden={notes().length === 0}>
        <summary className="button-secondary">{t.list(notes().length)}</summary>
        <ul>
          {notes().map((note) => (
            <li key={note.id} data-color={note.color}>
              <div className="sticky-content">
                <span>
                  {t.noPage} · {t.colors[note.color]}
                </span>
                <time datetime={new Date(note.createdAt * 1000).toISOString()}>
                  {new Date(note.createdAt * 1000).toLocaleDateString(
                    props.lang,
                  )}
                </time>
                <p>{note.note}</p>
              </div>
              <div className="sticky-actions">
                <button
                  type="button"
                  className="button-secondary"
                  aria-label={t.edit + ' (' + t.noPage + ')'}
                  onClick={() => edit(note)}
                >
                  {t.edit}
                </button>
                <button
                  type="button"
                  className="button-danger"
                  aria-label={t.remove + ' (' + t.noPage + ')'}
                  onClick={() => change(note)}
                >
                  {t.remove}
                </button>
              </div>
            </li>
          ))}
        </ul>
        <form
          className="sticky-paper"
          data-color={editColor()}
          hidden={editing() === null}
          onSubmit={submit}
        >
          <p className="sticky-editing">{editingLabel()}</p>
          <label>
            {t.memo}
            <textarea
              name="note"
              placeholder={t.placeholder}
              rows={4}
              onInput={(event: Event) =>
                setLength(
                  noteLength((event.target as HTMLTextAreaElement).value),
                )
              }
            />
          </label>
          {noteCount(length()).text && (
            <span
              className={
                noteCount(length()).full
                  ? 'note-count note-count-full'
                  : 'note-count'
              }
            >
              {noteCount(length()).text}
            </span>
          )}
          <fieldset>
            <legend>{t.palette}</legend>
            <div className="sticky-colors">
              {STICKY_COLORS.map((color) => (
                <label key={color}>
                  <input
                    type="radio"
                    name="color"
                    value={color}
                    onChange={() => setEditColor(color)}
                    aria-label={t.colors[color]}
                  />
                </label>
              ))}
            </div>
          </fieldset>
          <div className="sticky-actions">
            <button
              type="button"
              className="button-secondary"
              disabled={busy()}
              onClick={() => {
                setEditing(null)
                setStatus('')
                summary()
              }}
            >
              {t.cancel}
            </button>
            <button type="submit" className="button-primary" disabled={busy()}>
              {t.save}
            </button>
          </div>
        </form>
      </details>
      <span role="status">{status()}</span>
    </div>
  )
}
