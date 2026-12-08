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
  centerOver,
  pressedOutside,
  reportedPage,
  stickyLoginHref,
} from '../src/sticky-notes/viewer-note'
import { stickyText } from '../src/sticky-notes/viewer-text'

import { createStickyDialog } from '../src/sticky-notes/viewer-note-controller'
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
  // The same breakpoints as the end card: below them the card stays centered
  // in the window, as the end card fills the screen there.
  const wide = () =>
    !matchMedia('(max-width: 760px), (max-height: 540px)').matches
  function place() {
    const box = dialog()
    const stage = viewer()?.querySelector('.stage')
    if (!box.open || !stage || !wide()) {
      box.removeAttribute('data-placed')
      return
    }
    const at = centerOver(
      stage.getBoundingClientRect(),
      box.getBoundingClientRect(),
      {
        width: innerWidth,
        height: innerHeight,
      },
    )
    box.style.setProperty('--sticky-left', at.left + 'px')
    box.style.setProperty('--sticky-top', at.top + 'px')
    box.setAttribute('data-placed', '')
  }
  // A press on the backdrop reaches the dialog itself, outside its box.
  const onBackdrop = (event: MouseEvent) =>
    event.target === dialog() &&
    pressedOutside(
      dialog().getBoundingClientRect(),
      event.clientX,
      event.clientY,
    )
  let downOnBackdrop = false
  function pressed(event: MouseEvent) {
    // A drag that starts inside the card, such as selecting the memo, and
    // ends on the backdrop leaves the card open.
    if (downOnBackdrop && onBackdrop(event)) dialog().close()
    downOnBackdrop = false
  }
  const controller = createStickyDialog<number>({
    handOff() {
      // The end card already holds the last page's note: move into it rather
      // than open a second card over it.
      const card = viewer()?.hasAttribute('data-end-card-open')
      if (card)
        viewer()?.querySelector<HTMLElement>('.end-card textarea')?.focus()
      return Boolean(card)
    },
    page() {
      refresh()
      return page()
    },
    load: (current) => loadCardMemo(props.endpoint, current, props.externalKey),
    write: (action) =>
      writeCardMemo(props.endpoint, action, fetch, props.externalKey),
    schedule: (callback, delay) => window.setTimeout(callback, delay),
    cancel: (timer) => window.clearTimeout(timer),
    isOpen: () => dialog().open,
    showModal() {
      dialog().showModal()
      place()
    },
    setReady,
    setMemo: (text) => {
      memo().value = text
    },
    setColor: setSelectedColor,
    setSaved,
    setMessage: (key) => setMessage(key ? t[key] : ''),
    focusTrigger: () => root?.querySelector('button')?.focus(),
    focusMemo: () => memo().focus(),
    focusMemoUnlessMoved: () =>
      queueMicrotask(() => {
        const here = document.activeElement
        if (
          !dialog().contains(here) ||
          here?.classList.contains('sticky-close')
        )
          memo().focus()
      }),
    saved: (current) =>
      root?.dispatchEvent(
        new CustomEvent('sticky-note-saved', {
          bubbles: true,
          detail: { page: current },
        }),
      ),
    login,
  })
  function login() {
    location.assign(
      stickyLoginHref(viewer()?.dataset.currentSlide ?? props.slide),
    )
  }
  function keyDown(event: KeyboardEvent) {
    // Escape while composing cancels the conversion, not the note.
    if (event.key === 'Escape' && event.isComposing) event.preventDefault()
  }
  onMount(() => {
    dialog().addEventListener('close', controller.closed)
    addEventListener('resize', place)
    // The page behind a modal dialog can still scroll and move the slide.
    addEventListener('scroll', place, { passive: true })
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
      void controller.open()
    }
  })
  onCleanup(() => {
    controller.cancel()
    root
      ?.querySelector('dialog')
      ?.removeEventListener('close', controller.closed)
    viewer()?.removeEventListener('viewer-page-changed', refresh)
    removeEventListener('resize', place)
    removeEventListener('scroll', place)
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
        onClick={() => controller.open()}
      />
      <dialog
        className="sticky-dialog sticky-paper"
        data-color={selectedColor()}
        aria-labelledby="sticky-title"
        onKeyDown={keyDown}
        onPointerDown={(event: PointerEvent) => {
          downOnBackdrop = onBackdrop(event)
        }}
        onClick={pressed}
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
          onInput={() => controller.edit(memo().value, selectedColor())}
          onBlur={() => void controller.flush()}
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
                  onChange={() => controller.edit(memo().value, color)}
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
