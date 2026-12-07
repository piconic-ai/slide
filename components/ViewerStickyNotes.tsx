'use client'

import { createSignal, onMount, onCleanup } from '@barefootjs/client'
import { framePageNavigation } from '../src/share/frame-page-navigation-client'
import type { Lang } from '../src/site/i18n'
import { STICKY_COLORS } from '../src/sticky-notes/note-rules'
import {
  editBody,
  markLabel,
  pageMarks,
  readViewerNotes,
  targetPage,
  type ViewerNote,
} from '../src/sticky-notes/viewer-list'
import { stickyLoginHref } from '../src/sticky-notes/viewer-note'
import { stickyText } from '../src/sticky-notes/viewer-text'

interface ViewerStickyNotesProps {
  lang: Lang
  slide: string
  pageless?: boolean
  endpoint: string
}

export function ViewerStickyNotes(props: ViewerStickyNotesProps) {
  const t = stickyText[props.lang]
  const [notes, setNotes] = createSignal<ViewerNote[]>([])
  const [editing, setEditing] = createSignal<ViewerNote | null>(null)
  const [status, setStatus] = createSignal('')
  const [busy, setBusy] = createSignal(false)
  let root: HTMLElement | undefined
  let navigation: ReturnType<typeof framePageNavigation> | undefined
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
      const list = readViewerNotes(await response.json(), props.pageless)
      if (request === version) {
        setNotes(list)
        if (status() === t.loadError) setStatus('')
      }
    } catch {
      if (request === version && !quiet) setStatus(t.loadError)
    }
  }
  const onSaved = () => void refresh(true)
  const editingLabel = () => {
    const note = editing()
    return note ? t.editing(rowName(note)) : ''
  }
  const summary = () => root?.querySelector('summary')?.focus()
  const rowName = (note: ViewerNote) =>
    note.page === null ? t.noPage : t.page(note.page)
  function edit(note: ViewerNote) {
    if (busy()) return
    setEditing(note)
    setStatus('')
    const form = root!.querySelector('form')!
    const memo = form.querySelector('textarea')!
    memo.value = note.note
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
      setNotes(
        notes().flatMap((row) =>
          row.id !== note.id
            ? [row]
            : patch && !gone
              ? [{ ...row, ...patch }]
              : [],
        ),
      )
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
  // The slides' frame may be hydrated after this component, so it is looked up
  // when the reader first asks for a page.
  function frameNavigation() {
    if (navigation) return navigation
    const frame = viewer()?.querySelector<HTMLIFrameElement>(
      'iframe#deck[data-share]',
    )
    if (frame) navigation = framePageNavigation(frame)
    return navigation
  }
  const jump = (note: ViewerNote) =>
    frameNavigation()?.open(targetPage(note), true)
  onMount(() => {
    viewer()?.addEventListener('sticky-note-saved', onSaved)
    void refresh()
  })
  onCleanup(() => {
    ++version
    viewer()?.removeEventListener('sticky-note-saved', onSaved)
    navigation?.dispose()
  })
  return (
    <div
      className="viewer-sticky-notes"
      hidden={notes().length === 0 && !status()}
      ref={(el: HTMLElement) => {
        root = el
      }}
    >
      {!props.pageless && (
        <div className="sticky-marks">
          {pageMarks(notes()).map((note) => (
            <button
              key={note.id}
              type="button"
              data-color={note.color}
              aria-label={markLabel(note, props.lang)}
              onClick={() => jump(note)}
            >
              <span>{note.page}</span>
            </button>
          ))}
        </div>
      )}
      <details hidden={notes().length === 0}>
        <summary>
          {t.list} ({notes().length})
        </summary>
        <ul>
          {notes().map((note) => (
            <li key={note.id}>
              <span>{rowName(note)}</span>
              <span className="sticky-swatch" data-color={note.color}>
                {t.colors[note.color]}
              </span>
              <time datetime={new Date(note.createdAt * 1000).toISOString()}>
                {new Date(note.createdAt * 1000).toLocaleDateString(props.lang)}
              </time>
              <p>{note.note}</p>
              <div className="sticky-actions">
                {!props.pageless && (
                  <button
                    type="button"
                    className="button-secondary"
                    aria-label={t.jump + ' (' + rowName(note) + ')'}
                    onClick={() => jump(note)}
                  >
                    {t.jump}
                  </button>
                )}
                <button
                  type="button"
                  className="button-secondary"
                  aria-label={t.edit + ' (' + rowName(note) + ')'}
                  onClick={() => edit(note)}
                >
                  {t.edit}
                </button>
                <button
                  type="button"
                  className="button-danger"
                  aria-label={t.remove + ' (' + rowName(note) + ')'}
                  onClick={() => change(note)}
                >
                  {t.remove}
                </button>
              </div>
            </li>
          ))}
        </ul>
        <form hidden={editing() === null} onSubmit={submit}>
          <p className="sticky-editing">{editingLabel()}</p>
          <label>
            {t.memo}
            <textarea name="note" rows={4} />
          </label>
          <fieldset>
            <legend>{t.palette}</legend>
            <div className="sticky-colors">
              {STICKY_COLORS.map((color) => (
                <label key={color}>
                  <input
                    type="radio"
                    name="color"
                    value={color}
                    aria-label={t.colors[color]}
                  />
                </label>
              ))}
            </div>
          </fieldset>
          <div className="sticky-actions">
            <button type="submit" className="button-primary" disabled={busy()}>
              {t.save}
            </button>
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
          </div>
        </form>
      </details>
      <span role="status">{status()}</span>
    </div>
  )
}
