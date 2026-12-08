'use client'

import { createSignal, onCleanup, onMount } from '@barefootjs/client'
import { COMMUNITY_COLORS } from '../src/site/cover-pattern'
import type { Lang } from '../src/site/i18n'
import {
  DEFAULT_STICKY_COLOR,
  type StickyColor,
} from '../src/sticky-notes/note-rules'
import {
  addressPage,
  reportedPage,
  stickyLoginHref,
} from '../src/sticky-notes/viewer-note'
import { stickyText } from '../src/sticky-notes/viewer-text'

import type { SavedMemo } from '../src/sticky-notes/end-card'
import { createViewerNoteSession } from '../src/sticky-notes/viewer-note-controller'
import {
  loadCardMemo,
  writeCardMemo,
} from '../src/sticky-notes/end-card-client'

interface ViewerStickyNoteProps {
  externalKey?: string
  endpoint: string
  slide: string
  lang: Lang
}

export function ViewerStickyNote(props: ViewerStickyNoteProps) {
  const t = stickyText[props.lang]
  const [selectedColor, setSelectedColor] =
    createSignal<StickyColor>(DEFAULT_STICKY_COLOR)
  const [page, setPage] = createSignal<number | null>(null)
  const [message, setMessage] = createSignal('')
  const [saved, setSaved] = createSignal(false)
  const [ready, setReady] = createSignal(false)
  let loadVersion = 0
  let session: ReturnType<typeof createViewerNoteSession<number>> | undefined
  let root: HTMLElement | undefined
  const dialog = () => root!.querySelector('dialog')!
  const memo = () => dialog().querySelector('textarea')!
  const viewer = () => root?.closest<HTMLElement>('.viewer')
  function refresh() {
    if (!dialog().open && !props.externalKey)
      setPage(
        reportedPage(viewer()?.dataset.currentSlide) ??
          addressPage(location.pathname),
      )
  }
  async function open() {
    if (dialog().open) return
    // A failed save of the previous memo reopens it instead of a fresh note.
    await session?.settled()
    if (dialog().open) return
    refresh()
    const current = page()
    const version = ++loadVersion
    session = undefined
    setReady(false)
    memo().value = ''
    setSelectedColor(DEFAULT_STICKY_COLOR)
    setSaved(false)
    setMessage('')
    root?.querySelector('button')?.focus()
    dialog().showModal()
    memo().focus()
    const result = await loadCardMemo(
      props.endpoint,
      current,
      props.externalKey,
    )
    if (version !== loadVersion || !dialog().open) return
    if (result.kind === 'login') return login()
    if (result.kind === 'failed') {
      setMessage(t.loadError)
      return
    }
    session = startSession(current, result.note)
    memo().value = result.note?.note ?? ''
    setSelectedColor(result.note?.color ?? DEFAULT_STICKY_COLOR)
    setReady(true)
    // The memo was disabled while loading: focus it once it can be written,
    // unless the reader has already moved on from the close button.
    queueMicrotask(() => {
      const here = document.activeElement
      if (!dialog().contains(here) || here?.classList.contains('sticky-close'))
        memo().focus()
    })
  }
  function startSession(current: number | null, existing: SavedMemo | null) {
    const active = createViewerNoteSession<number>(
      current,
      {
        schedule: (callback, delay) => window.setTimeout(callback, delay),
        cancel: (timer) => window.clearTimeout(timer),
        write: (action) =>
          writeCardMemo(props.endpoint, action, fetch, props.externalKey),
        feedback(value) {
          if (session !== active) return
          setSaved(value === 'savedShort')
          setMessage(value && value !== 'savedShort' ? t[value] : '')
          // A save that fails after closing brings the memo back with the error.
          if (value && value !== 'savedShort' && !dialog().open)
            dialog().showModal()
        },
        saved: () =>
          root?.dispatchEvent(
            new CustomEvent('sticky-note-saved', {
              bubbles: true,
              detail: { page: current },
            }),
          ),
        login,
      },
      existing,
    )
    return active
  }
  function login() {
    location.assign(
      stickyLoginHref(viewer()?.dataset.currentSlide ?? props.slide),
    )
  }
  function edit(color: StickyColor) {
    if (!ready()) return
    setSelectedColor(color)
    session?.edit({ note: memo().value, color })
  }
  function closed() {
    root?.querySelector('button')?.focus()
    if (!dialog().open) void session?.flush()
  }
  function keyDown(event: KeyboardEvent) {
    // Escape while composing cancels the conversion, not the note.
    if (event.key === 'Escape' && event.isComposing) event.preventDefault()
  }
  onMount(() => {
    dialog().addEventListener('close', closed)
    if (!props.externalKey)
      viewer()?.addEventListener('viewer-page-changed', refresh)
    const url = new URL(location.href)
    if (
      props.externalKey
        ? url.hash === '#sticky=new'
        : url.searchParams.get('sticky') === 'new'
    ) {
      if (props.externalKey) url.hash = ''
      else url.searchParams.delete('sticky')
      history.replaceState(history.state, '', url)
      open()
    }
  })
  onCleanup(() => {
    loadVersion++
    root?.querySelector('dialog')?.removeEventListener('close', closed)
    viewer()?.removeEventListener('viewer-page-changed', refresh)
  })
  return (
    <div
      className="sticky-control"
      ref={(element: HTMLElement) => {
        root = element
      }}
    >
      <button
        type="button"
        className="button-secondary sticky-trigger"
        aria-label={t.label}
        aria-haspopup="dialog"
        onClick={open}
      />
      <dialog
        className="sticky-dialog sticky-paper"
        data-color={selectedColor()}
        aria-labelledby="sticky-title"
        onKeyDown={keyDown}
      >
        <span id="sticky-title" className="visually-hidden">
          {t.title(page())}
        </span>
        <div className="sticky-dialog-row">
          <span>{t.pageLabel(page())}</span>
          <button
            type="button"
            className="sticky-close"
            aria-label={t.close}
            onClick={() => dialog().close()}
          >
            ×
          </button>
        </div>
        <textarea
          disabled={!ready()}
          name="note"
          aria-label={t.memoLabel}
          placeholder={t.placeholder}
          onInput={() => edit(selectedColor())}
          onBlur={() => void session?.flush()}
        />
        <div className="sticky-dialog-row">
          <div
            className="sticky-colors"
            role="radiogroup"
            aria-label={t.palette}
          >
            {COMMUNITY_COLORS.map((color) => (
              <label key={color}>
                <input
                  disabled={!ready()}
                  type="radio"
                  name="color"
                  value={color}
                  onChange={() => edit(color)}
                  checked={color === selectedColor()}
                  aria-label={t.colors[color]}
                />
              </label>
            ))}
          </div>
          <span role="status">{saved() ? t.savedShort : ''}</span>
          <span role="alert">{message()}</span>
        </div>
      </dialog>
    </div>
  )
}
