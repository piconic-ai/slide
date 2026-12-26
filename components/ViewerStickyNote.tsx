'use client'

import { StickyMark } from './StickyMark'
import { Button } from './ui/button'
import { createSignal, onCleanup, onMount } from '@barefootjs/client'
import { answerSettled } from '../src/sticky-notes/sticky-settle'
import { dialogCopyText } from '../src/sticky-notes/copy-text'
import type { Lang } from '../src/site/i18n'
import {
  DEFAULT_STICKY_COLOR,
  type StickyColor,
  noteLength,
} from '../src/sticky-notes/note-rules'
import {
  addressPage,
  reportedPage,
  stickyLoginHref,
} from '../src/sticky-notes/viewer-note'
import { watchExternalNoteMarker } from '../src/sticky-notes/external-note-marker-client'
import { connectStickyPages } from '../src/sticky-notes/viewer-pages-client'
import { stickyText } from '../src/sticky-notes/viewer-text'
import { setNoteMenuLift } from '../src/sticky-notes/note-menu-dom'
import { pendingDeletes } from '../src/sticky-notes/undo-store'
import { deleteStickyNote } from '../src/sticky-notes/delete-client'
import { NoteCard } from './NoteCard'

import {
  createBackdropPress,
  createNotePlacement,
  createStickyDialog,
  focusUnlessMoved,
  handOffToEndCard,
  putPlacement,
} from '../src/sticky-notes/viewer-note-controller'
import {
  loadCardMemo,
  writeCardMemo,
} from '../src/sticky-notes/end-card-client'

interface ViewerStickyNoteProps {
  externalKey?: string
  endpoint: string
  title: string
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
  const [length, setLength] = createSignal(0)
  const [ready, setReady] = createSignal(false)
  const [hasNote, setHasNote] = createSignal(false)
  const [pageHasNote, setPageHasNote] = createSignal(false)
  let stopAnswering: (() => void) | undefined
  let disconnectPages: (() => void) | undefined
  let root: HTMLElement | undefined
  const dialog = () => root!.querySelector('dialog')!
  const memo = () => dialog().querySelector('textarea')!
  const viewer = () => root?.closest<HTMLElement>('.viewer')
  let notePath = props.slide
  function copyText() {
    // Read each prop by name: the compiler serializes only the props a
    // component reads, so passing `props` whole left `title` out of the
    // browser's copy (the copy then failed on `title.trim()`).
    return dialogCopyText(
      { lang: props.lang, title: props.title, externalKey: props.externalKey },
      memo().value,
      page(),
      notePath,
      location.origin,
    )
  }
  function refresh() {
    if (!dialog().open && !props.externalKey) {
      notePath = viewer()?.dataset.currentSlide ?? location.pathname
      setPage(
        reportedPage(viewer()?.dataset.currentSlide) ??
          addressPage(location.pathname),
      )
    }
  }
  // The same breakpoints as the end card: below them the card stays centered
  // in the window, as the end card fills the screen there.
  const wide = () =>
    !matchMedia('(max-width: 760px), (max-height: 600px)').matches
  const place = createNotePlacement({
    isOpen: () => dialog().open,
    wide,
    stage: () => viewer()?.querySelector('.stage')?.getBoundingClientRect(),
    card: () => dialog().getBoundingClientRect(),
    view: () => ({ width: innerWidth, height: innerHeight }),
    put: (at) => putPlacement(dialog(), at),
  })
  // A press on the backdrop reaches the dialog itself, outside its box.
  const backdrop = createBackdropPress(
    (event: MouseEvent) => event.target === dialog(),
    () => dialog().close(),
  )
  const controller = createStickyDialog<number>({
    deletes: () => pendingDeletes(deleteStickyNote),
    close: () => dialog().close(),
    handOff: () => handOffToEndCard(viewer()),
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
    setHasNote,
    setMemo: (text) => {
      memo().value = text
      setLength(noteLength(text))
    },
    setColor: setSelectedColor,
    setSaved,
    setMessage: (key) => setMessage(key ? t[key] : ''),
    focusTrigger: () => root?.querySelector('button')?.focus(),
    focusMemo: () => memo().focus(),
    focusMemoUnlessMoved: () =>
      queueMicrotask(() =>
        focusUnlessMoved(dialog(), document.activeElement, memo()),
      ),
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
    const deck = viewer()
    if (deck) stopAnswering = answerSettled(deck, controller.settled)
    // The page the dialog is for follows the page the slide reports.
    if (!props.externalKey)
      deck?.addEventListener('viewer-page-changed', refresh)
    if (deck && props.externalKey)
      disconnectPages = watchExternalNoteMarker({
        viewer: deck,
        endpoint: props.endpoint,
        key: props.externalKey,
        deletes: pendingDeletes(deleteStickyNote),
        setHasNote: setPageHasNote,
      })
    if (deck && !props.externalKey)
      disconnectPages = connectStickyPages(
        deck,
        props.endpoint,
        setPageHasNote,
        controller.open,
        pendingDeletes(deleteStickyNote),
      )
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
    stopAnswering?.()
    disconnectPages?.()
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
      <Button
        type="button"
        variant="outline"
        className="sticky-trigger"
        data-has-note={pageHasNote() ? '' : undefined}
        aria-haspopup="dialog"
        onClick={() => controller.open()}
      >
        <StickyMark />
        <span>{t.label}</span>
      </Button>
      <dialog
        className="sticky-dialog"
        data-color={selectedColor()}
        aria-labelledby="sticky-title"
        onKeyDown={keyDown}
        onPointerDown={backdrop.down}
        onPointerUp={backdrop.up}
        onClick={backdrop.click}
      >
        <span id="sticky-title" className="visually-hidden">
          {t.title(page())}
        </span>
        <NoteCard
          editor={{ mode: 'editing' }}
          onDelete={controller.remove}
          onMenuLift={(px: number) =>
            setNoteMenuLift(root?.querySelector('dialog'), px)
          }
          name="color"
          color={selectedColor()}
          disabled={!ready()}
          memoLabel={t.memoLabel}
          placeholder={t.placeholder}
          hasNote={hasNote()}
          menuLabels={t}
          copyText={copyText}
          palette={t.palette}
          colorNames={t.colors}
          memoLength={length()}
          status={saved() ? t.savedShort : ''}
          error={message()}
          closeLabel={t.close}
          closeClass="sticky-close"
          onMemoInput={() => {
            setLength(noteLength(memo().value))
            controller.edit(memo().value, selectedColor())
          }}
          onMemoBlur={controller.flush}
          onColor={(_: Event, color: StickyColor) =>
            controller.edit(memo().value, color)
          }
          onClose={() => dialog().close()}
        />
      </dialog>
    </div>
  )
}
