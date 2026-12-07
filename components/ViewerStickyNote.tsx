'use client'

import { createSignal, onCleanup, onMount } from '@barefootjs/client'
import { COMMUNITY_COLORS } from '../src/site/cover-pattern'
import type { Lang } from '../src/site/i18n'
import { DEFAULT_STICKY_COLOR } from '../src/sticky-notes/note'
import {
  reportedPage,
  stickyBody,
  stickyLoginHref,
  stickyOutcome,
} from '../src/sticky-notes/viewer-note'
import { stickyText } from '../src/sticky-notes/viewer-text'

interface ViewerStickyNoteProps {
  endpoint: string
  slide: string
  lang: Lang
}

export function ViewerStickyNote(props: ViewerStickyNoteProps) {
  const t = stickyText[props.lang]
  const [page, setPage] = createSignal<number | null>(null)
  const [busy, setBusy] = createSignal(false)
  const [failed, setFailed] = createSignal(false)
  const [saved, setSaved] = createSignal(false)
  const [expired, setExpired] = createSignal(false)
  let root: HTMLElement | undefined
  const dialog = () => root!.querySelector('dialog')!
  const form = () => root!.querySelector('form')!
  const viewer = () => root?.closest<HTMLElement>('.viewer')
  const refresh = () => setPage(reportedPage(viewer()?.dataset.currentSlide))
  function open() {
    if (busy()) return
    form().reset()
    setSaved(false)
    setFailed(false)
    refresh()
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
    setFailed(!body.success)
    if (!body.success) return
    setBusy(true)
    try {
      const response = await fetch(props.endpoint, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body.data),
      })
      const outcome = stickyOutcome(response.status)
      if (outcome === 'saved') {
        form().reset()
        close()
        setSaved(true)
      } else if (outcome === 'login') {
        close()
        setExpired(true)
        const link = root?.querySelector('a')
        if (link) {
          link.href = stickyLoginHref(
            viewer()?.dataset.currentSlide ?? props.slide,
          )
          link.click()
        }
      } else setFailed(true)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  onMount(() => {
    viewer()?.addEventListener('viewer-page-changed', refresh)
    const url = new URL(location.href)
    if (url.searchParams.get('sticky') === 'new') {
      url.searchParams.delete('sticky')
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
        hidden={expired()}
        onClick={open}
      />
      <a
        className="button-secondary sticky-trigger"
        aria-label={t.label}
        aria-haspopup="dialog"
        hidden={!expired()}
        data-slide-return=""
        data-login-prompt="sticky"
        href={stickyLoginHref(props.slide)}
      />
      <dialog className="sticky-dialog" aria-labelledby="sticky-title">
        <form onSubmit={submit}>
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
                    checked={color === DEFAULT_STICKY_COLOR}
                    aria-label={t.colors[color]}
                  />
                </label>
              ))}
            </div>
          </fieldset>
          <p role="alert" hidden={!failed()}>
            {t.error}
          </p>
          <div className="sticky-actions">
            <button type="submit" className="button-primary" disabled={busy()}>
              {t.stick}
            </button>
            <button type="button" className="button-secondary" onClick={close}>
              {t.close}
            </button>
          </div>
        </form>
      </dialog>
      <span role="status">{saved() ? t.done : ''}</span>
    </div>
  )
}
