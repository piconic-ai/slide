'use client'

import {
  createMemo,
  createSignal,
  onMount,
  onCleanup,
} from '@barefootjs/client'
import { framePageNavigation } from '../src/share/frame-page-navigation-client'
import type { Lang } from '../src/site/i18n'
import {
  STICKY_COLORS,
  noteCount,
  noteLength,
} from '../src/sticky-notes/note-rules'
import {
  editBody,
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
  const marks = createMemo(() => pageMarks(notes(), props.lang))
  const [editColor, setEditColor] = createSignal<
    ViewerNote['color'] | undefined
  >(undefined)
  const [editing, setEditing] = createSignal<ViewerNote | null>(null)
  const [status, setStatus] = createSignal('')
  const [busy, setBusy] = createSignal(false)
  const [length, setLength] = createSignal(0)
  let root: HTMLElement | undefined
  let navigation: ReturnType<typeof framePageNavigation> | undefined
  let version = 0
  const viewer = () => root?.closest<HTMLElement>('.viewer')
  function login() {
    location.assign(
      stickyLoginHref(viewer()?.dataset.currentSlide ?? props.slide),
    )
  }
  async function refresh(quiet = false, savedPage?: number | null) {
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
        if (savedPage != null) {
          requestAnimationFrame(() => {
            if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
            root
              ?.querySelector(`[data-mark-page="${savedPage}"]`)
              ?.animate(
                [
                  { transform: 'scale(1)' },
                  { transform: 'scale(1.08)' },
                  { transform: 'scale(1)' },
                ],
                300,
              )
          })
        }
        if (status() === t.loadError) setStatus('')
      }
    } catch {
      if (request === version && !quiet) setStatus(t.loadError)
    }
  }
  const onSaved = (event: Event) =>
    void refresh(
      true,
      (event as CustomEvent<{ page: number | null }>).detail?.page,
    )
  const editingLabel = () => {
    const note = editing()
    return note ? t.editing(rowName(note)) : ''
  }
  const summary = () => root?.querySelector('summary')?.focus()
  const rowName = (note: ViewerNote) =>
    note.page === null ? t.noPage : t.page(note.page)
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
        <div className="sticky-marks" hidden={marks().length === 0}>
          <h2>{t.label}</h2>
          {marks().map((mark) => (
            <span
              className="sticky-mark"
              key={mark.page}
              data-mark-page={mark.page}
            >
              <span aria-hidden="true">{mark.page}</span>
              {mark.dots.map((note) => (
                <span
                  key={note.id}
                  className="sticky-dot"
                  data-color={note.color}
                  aria-hidden="true"
                />
              ))}
              {mark.count > 3 && (
                <span aria-hidden="true">+{mark.count - 3}</span>
              )}
              <button
                type="button"
                aria-label={mark.label}
                onClick={() => jump(mark.dots[0])}
              />
            </span>
          ))}
        </div>
      )}
      <details hidden={notes().length === 0}>
        <summary className="button-secondary">{t.list(notes().length)}</summary>
        <ul>
          {notes().map((note) => (
            <li key={note.id} data-color={note.color}>
              <div className="sticky-content">
                <span>
                  {rowName(note)} · {t.colors[note.color]}
                </span>
                <time datetime={new Date(note.createdAt * 1000).toISOString()}>
                  {new Date(note.createdAt * 1000).toLocaleDateString(
                    props.lang,
                  )}
                </time>
                <p>{note.note}</p>
              </div>
              <div className="sticky-actions">
                {!props.pageless && (
                  <button
                    type="button"
                    className="sticky-row-jump"
                    aria-label={t.jump + ' (' + rowName(note) + ')'}
                    onClick={() => jump(note)}
                  />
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
