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
  memoRefused,
  reportedPage,
  stickyBody,
  stickyLoginHref,
  stickyOutcome,
} from '../src/sticky-notes/viewer-note'
import { stickyText } from '../src/sticky-notes/viewer-text'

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
  const [busy, setBusy] = createSignal(false)
  const [message, setMessage] = createSignal<string | null>(null)
  const [saved, setSaved] = createSignal(false)
  let root: HTMLElement | undefined
  const dialog = () => root!.querySelector('dialog')!
  const form = () => root!.querySelector('form')!
  const viewer = () => root?.closest<HTMLElement>('.viewer')
  const refresh = () =>
    setPage(
      reportedPage(viewer()?.dataset.currentSlide) ??
        addressPage(location.pathname),
    )
  function open() {
    if (busy()) return
    form().reset()
    setSelectedColor(DEFAULT_STICKY_COLOR)
    setSaved(false)
    setMessage(null)
    if (!props.externalKey) refresh()
    root?.querySelector('button')?.focus()
    dialog().showModal()
    root?.querySelector('textarea')?.focus()
  }
  function close() {
    dialog().close()
    root?.querySelector('button')?.focus()
  }
  async function submit(event: Event) {
    event.preventDefault()
    if (busy()) return
    const fields = new FormData(form())
    const body = stickyBody(fields.get('note'), fields.get('color'), page())
    if (!body.success) {
      setMessage(memoRefused(body) ? t.tooLong : t.error)
      return
    }
    setBusy(true)
    try {
      const response = await fetch(props.endpoint, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          props.externalKey
            ? {
                key: props.externalKey,
                note: body.data.note,
                color: body.data.color,
              }
            : body.data,
        ),
      })
      const outcome = stickyOutcome(response.status)
      if (outcome === 'saved') {
        form().reset()
        close()
        setSaved(true)
        root?.dispatchEvent(
          new CustomEvent('sticky-note-saved', {
            bubbles: true,
            detail: { page: body.data.page },
          }),
        )
      } else if (outcome === 'login') {
        // The session ended: the sign-in entrance brings the reader back here.
        close()
        location.assign(
          stickyLoginHref(viewer()?.dataset.currentSlide ?? props.slide),
        )
      } else setMessage(outcome === 'forbidden' ? t.forbidden : t.error)
    } catch {
      setMessage(t.error)
    } finally {
      setBusy(false)
    }
  }
  onMount(() => {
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
  onCleanup(() => viewer()?.removeEventListener('viewer-page-changed', refresh))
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
        className="sticky-dialog"
        data-color={selectedColor()}
        aria-labelledby="sticky-title"
      >
        <form className="sticky-paper" onSubmit={submit}>
          <h2 id="sticky-title">{t.title(page())}</h2>
          <label>
            {t.memo}
            <textarea name="note" placeholder={t.placeholder} rows={4} />
          </label>
          <fieldset>
            <legend>{t.palette}</legend>
            <div className="sticky-colors">
              {COMMUNITY_COLORS.map((color) => (
                <label key={color}>
                  <input
                    type="radio"
                    name="color"
                    value={color}
                    onChange={() => setSelectedColor(color)}
                    checked={color === DEFAULT_STICKY_COLOR}
                    aria-label={t.colors[color]}
                  />
                </label>
              ))}
            </div>
          </fieldset>
          <p role="alert" hidden={message() === null}>
            {message()}
          </p>
          <div className="sticky-actions">
            <button type="button" className="button-secondary" onClick={close}>
              {t.close}
            </button>{' '}
            <button type="submit" className="button-primary" disabled={busy()}>
              {t.stick}
            </button>
          </div>
        </form>
      </dialog>
      <span className="visually-hidden" role="status">
        {saved() ? t.done : ''}
      </span>
    </div>
  )
}
