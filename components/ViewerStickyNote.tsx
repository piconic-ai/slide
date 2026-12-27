'use client'

import { createSignal, onCleanup, onMount } from '@barefootjs/client'
import type { Lang } from '../src/site/i18n'
import { deleteStickyNote } from '../src/sticky-notes/delete-client'
import { noteCount, noteLength } from '../src/sticky-notes/note-rules'
import {
  comesBackToWrite,
  givesUp,
  makeRoomForKeys,
  saveSheet,
  sends,
  tellWriting,
} from '../src/sticky-notes/note-sheet-client'
import {
  canKeep,
  createNoteSheet,
  type Sheet,
  type SheetError,
} from '../src/sticky-notes/note-sheet-controller'
import { pendingDeletes } from '../src/sticky-notes/undo-store'
import type { NoteAsked } from '../src/sticky-notes/notes-beside-client'
import type { ViewerNote } from '../src/sticky-notes/viewer-list'
import {
  addressPage,
  reportedPage,
  stickyLoginHref,
} from '../src/sticky-notes/viewer-note'
import { handOffToEndCard } from '../src/sticky-notes/end-card-press'
import { stickyText } from '../src/sticky-notes/viewer-text'
import { StickyMark } from './StickyMark'
import { Button } from './ui/button'
import { Textarea } from './ui/textarea'

const isButton = (target: EventTarget | null) =>
  target instanceof Element && target.closest('button') !== null

/**
 * The round button at the lower right of the slides, and the sheet that it brings
 * out (F48-AC107). While one writes, the same button sticks the sheet.
 */
export function ViewerStickyNote(props: {
  lang: Lang
  /** The share path that the page was opened with. */
  slide: string
  endpoint: string
  externalKey?: string
}) {
  const t = stickyText[props.lang]
  const [sheet, setSheet] = createSignal<Sheet>({ kind: 'away' })
  const [inView, setInView] = createSignal<number | null>(null)
  const [length, setLength] = createSignal(0)
  const [isReady, setReady] = createSignal(false)
  const [isSaving, setSaving] = createSignal(false)
  const [error, setError] = createSignal<SheetError | null>(null)
  const [isOffered, setOffered] = createSignal(false)
  const [said, setSaid] = createSignal('')
  let place: HTMLElement | undefined
  let settled: (() => void) | undefined
  const viewer = () => place?.closest<HTMLElement>('.viewer')
  const memo = () => place!.querySelector('textarea')!
  const measure = () => {
    setLength(noteLength(memo().value))
    setReady(canKeep(memo().value))
  }
  const pageNow = () =>
    props.externalKey
      ? null
      : (reportedPage(viewer()?.dataset.currentSlide) ??
        addressPage(location.pathname))
  const readPage = () => {
    setInView(pageNow())
    controller.place(pageNow())
  }
  /** The note that a page has already, while it holds no more than one (#1670). */
  const noteOn = (page: number | null) => {
    const detail: NoteAsked = { page }
    viewer()?.dispatchEvent(new CustomEvent('sticky-note-ask', { detail }))
    return detail.note
  }
  const showSheet = (next: Sheet) => {
    const wasAway = sheet().kind === 'away'
    setSheet(next)
    setSaid('')
    if (!place || wasAway === (next.kind === 'away')) return
    tellWriting(place, wasAway)
    settled?.()
    settled = wasAway ? makeRoomForKeys(place) : undefined
  }
  const controller = createNoteSheet<number>({
    show: showSheet,
    showSaving: setSaving,
    showError: setError,
    showOffer: setOffered,
    memo: {
      get: () => memo().value,
      set(text) {
        memo().value = text
        // One goes on after what is there.
        memo().setSelectionRange(text.length, text.length)
        measure()
      },
      focus: () => memo().focus({ preventScroll: true }),
    },
    focusButton: () =>
      place!.querySelector('button')!.focus({ preventScroll: true }),
    page: pageNow,
    isTaken(page) {
      if (handOffToEndCard(viewer())) return true
      const there = noteOn(page)
      if (there) controller.edit(there)
      return there !== undefined
    },
    async save(open, text) {
      const target = {
        endpoint: props.endpoint,
        externalKey: props.externalKey,
      }
      if (open.kind === 'edit') return saveSheet(target, open, text)
      // What is being deleted there would take the new one along.
      const deletes = pendingDeletes(deleteStickyNote)
      const going = deletes.pendingOnPage(open.page)
      if (going) await deletes.commitNow(going.id)
      // It may be back, or another one there by now: the new memo goes on after that,
      // and not over it.
      const there = noteOn(open.page)
      if (!there) return saveSheet(target, open, text)
      const { id, page, note } = there
      const both = `${note}\n${text}`
      return saveSheet(target, { kind: 'edit', id, page, was: note }, both)
    },
    saved(note) {
      setSaid(t.savedShort)
      viewer()?.dispatchEvent(
        new CustomEvent('sticky-note-saved', { detail: { note } }),
      )
    },
    login: () =>
      location.assign(
        stickyLoginHref(viewer()?.dataset.currentSlide ?? props.slide),
      ),
    schedule: (run, delay) => window.setTimeout(run, delay),
    cancel: (timer) => window.clearTimeout(timer),
  })
  const title = () => {
    const now = sheet()
    if (now.kind === 'edit') return t.editing
    return t.title(now.kind === 'new' ? now.page : inView())
  }
  const failure = () => {
    const now = error()
    return now ? t[now] : ''
  }
  /** Where it will be stuck, once the slides are turned to another page (F48-AC109). */
  const elsewhere = () => {
    const now = sheet()
    if (now.kind === 'away' || now.page === null) return ''
    return now.page === inView() ? '' : t.page(now.page)
  }
  const memoKey = (event: KeyboardEvent) => {
    if (!sends(event)) return
    event.preventDefault()
    void controller.press()
  }
  const pageKey = (event: KeyboardEvent) => {
    if (sheet().kind !== 'away' && givesUp(event)) controller.close()
  }
  const edit = (event: Event) => {
    const note = (event as CustomEvent<ViewerNote>).detail
    // The card of the last page, while it is out, has the note of the page in view.
    if (note.page === pageNow() && handOffToEndCard(viewer())) return
    controller.edit(note)
  }
  // The buttons beside the memo leave it the focus, and so the keyboard of a phone:
  // one turns the page and writes on.
  const stay = (event: Event) => {
    if (sheet().kind !== 'away' && isButton(event.target))
      event.preventDefault()
  }
  let unwatch: (() => void) | undefined
  const mount = (element: HTMLElement) => {
    place = element
    const deletes = pendingDeletes(deleteStickyNote)
    unwatch = deletes.subscribe(() => controller.drop(deletes.isRemoved))
    viewer()?.addEventListener('mousedown', stay)
    viewer()?.addEventListener('viewer-page-changed', readPage)
    // From the menu of a note beside the slides.
    viewer()?.addEventListener('sticky-note-edit', edit)
    document.addEventListener('keydown', pageKey)
    readPage()
  }
  onMount(() => {
    // Once the page has settled: the memo of a sheet that is not out takes no focus.
    if (comesBackToWrite(props.externalKey !== undefined))
      queueMicrotask(() => void controller.press())
  })
  onCleanup(() => {
    controller.dispose()
    settled?.()
    unwatch?.()
    viewer()?.removeEventListener('mousedown', stay)
    viewer()?.removeEventListener('viewer-page-changed', readPage)
    viewer()?.removeEventListener('sticky-note-edit', edit)
    document.removeEventListener('keydown', pageKey)
  })
  return (
    <div className="sticky-control" ref={mount}>
      <Button
        type="button"
        variant="outline"
        className="sticky-trigger"
        data-sheet={sheet().kind}
        disabled={sheet().kind !== 'away' && !isReady()}
        aria-busy={isSaving() ? 'true' : undefined}
        onClick={() => controller.press()}
      >
        <StickyMark />
        <svg className="stick-mark" viewBox="0 0 28 28" aria-hidden="true">
          <path d="M14 22V7M7.5 13 14 6.5l6.5 6.5" />
        </svg>
        <svg className="keep-mark" viewBox="0 0 28 28" aria-hidden="true">
          <path d="M5.5 14.5l5.5 5.5L22.5 8" />
        </svg>
        <span>
          {sheet().kind === 'away'
            ? t.label
            : sheet().kind === 'new'
              ? t.stick
              : t.keep}
        </span>
      </Button>
      <div
        className="paper note-sheet"
        role="dialog"
        aria-label={title()}
        hidden={sheet().kind === 'away'}
      >
        <Textarea
          aria-label={t.memoLabel}
          placeholder={t.placeholder}
          readonly={isSaving()}
          onInput={measure}
          onKeyDown={memoKey}
        />
        <Button
          type="button"
          variant="outline"
          className="note-sheet-close"
          aria-label={t.close}
          onClick={() => controller.close()}
        >
          <svg viewBox="0 0 28 28" aria-hidden="true">
            <path d="M7 7l14 14M21 7 7 21" />
          </svg>
        </Button>
        <p className="note-sheet-row">
          <span>{elsewhere()}</span>
          <span role="alert">{failure()}</span>
          <span
            className={noteCount(length()).full ? 'note-count-full' : undefined}
          >
            {noteCount(length()).text}
          </span>
        </p>
      </div>
      <i className="note-floor" aria-hidden="true" />
      <span className="visually-hidden" role="status">
        {said()}
      </span>
      <div
        className="note-undo-toast of-draft"
        role="status"
        hidden={!isOffered()}
      >
        <span>{isOffered() ? t.draftGone : ''}</span>
        <Button
          type="button"
          variant="outline"
          onClick={() => controller.undo()}
        >
          {t.undo}
        </Button>
      </div>
    </div>
  )
}
