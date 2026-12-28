'use client'

import { createSignal, onCleanup, onMount } from '@barefootjs/client'
import { focusSlides } from '../src/share/viewer-deck-frame-client'
import type { Lang } from '../src/site/i18n'
import { deleteStickyNote } from '../src/sticky-notes/delete-client'
import { connectDraft } from '../src/sticky-notes/note-draft-client'
import { hearNoteKey } from '../src/sticky-notes/note-key-client'
import { noteCount, noteLength } from '../src/sticky-notes/note-rules'
import {
  comesBackToWrite,
  givesUp,
  keepNote,
  makeRoomForKeys,
  noteThere,
  sends,
  tellGone,
  tellNote,
  tellWriting,
} from '../src/sticky-notes/note-sheet-client'
import {
  canKeep,
  createNoteSheet,
  isTouched,
  type Sheet,
  type SheetError,
} from '../src/sticky-notes/note-sheet-controller'
import { pendingDeletes } from '../src/sticky-notes/undo-store'
import type { ViewerNote } from '../src/sticky-notes/viewer-list'
import {
  addressPage,
  reportedPage,
  stickyLoginHref,
} from '../src/sticky-notes/viewer-note'
import { stickyText } from '../src/sticky-notes/viewer-text'
import { StickyMark } from './StickyMark'
import { Button } from './ui/button'
import { Textarea } from './ui/textarea'
import { Tooltip } from './ui/tooltip'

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
  /** Whom the page was made for. */
  reader: string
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
  /** Where one was when the key brought the sheet out (F48-AC149). */
  let from: HTMLElement | null = null
  const viewer = () => place?.closest<HTMLElement>('.viewer')
  const deck = () => viewer()?.querySelector<HTMLIFrameElement>('iframe#deck')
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
  let draft: ReturnType<typeof connectDraft> | undefined
  let isDue = false
  /** Once the sheet and its memo are both as they are to be: they change one by one. */
  const keepDraft = () => {
    if (isDue) return
    isDue = true
    queueMicrotask(() => {
      isDue = false
      const now = sheet()
      const isWritten = now.kind !== 'away' && isTouched(now, memo().value)
      draft?.write(isWritten ? { sheet: now, text: memo().value } : null)
    })
  }
  const written = () => {
    measure()
    keepDraft()
    // It was said of what was there before.
    setError(null)
  }
  const showSheet = (next: Sheet) => {
    const wasAway = sheet().kind === 'away'
    setSheet(next)
    keepDraft()
    setSaid('')
    if (!place || wasAway === (next.kind === 'away')) return
    tellWriting(place, wasAway)
    settled?.()
    settled = wasAway ? makeRoomForKeys(place) : undefined
  }
  const toLogin = () =>
    location.assign(
      stickyLoginHref(viewer()?.dataset.currentSlide ?? props.slide),
    )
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
        written()
      },
      focus: () => memo().focus({ preventScroll: true }),
    },
    leave() {
      const frame = deck()
      const back = from
      from = null
      // One turns the pages with the keys, and goes on with that.
      if (frame && back === frame) return focusSlides(frame)
      const to = back?.isConnected ? back : place!.querySelector('button')!
      to.focus({ preventScroll: true })
    },
    page: pageNow,
    isTaken(page) {
      const there = noteThere(viewer(), page)
      if (there) controller.edit(there)
      return there !== undefined
    },
    save: (open, text) =>
      keepNote(
        { endpoint: props.endpoint, externalKey: props.externalKey },
        pendingDeletes(deleteStickyNote),
        open,
        text,
      ),
    saved(note) {
      setSaid(t.savedShort)
      tellNote(viewer(), note, true)
    },
    found: (note) => void tellNote(viewer(), note, false),
    gone: (id) => void tellGone(viewer(), id),
    login: toLogin,
    schedule: (run, delay) => window.setTimeout(run, delay),
    cancel: (timer) => window.clearTimeout(timer),
  })
  const title = () => {
    const now = sheet()
    if (now.kind === 'edit') return t.editing
    return t.title(now.kind === 'new' ? now.page : inView())
  }
  /** What the button does now. It shows a sign, and says this to a screen reader. */
  const name = () => {
    const { kind } = sheet()
    return kind === 'away' ? t.label : kind === 'new' ? t.stick : t.keep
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
  const edit = (event: Event) =>
    controller.edit((event as CustomEvent<ViewerNote>).detail)
  // The buttons beside the memo leave it the focus, and so the keyboard of a phone:
  // one turns the page and writes on.
  const stay = (event: Event) => {
    if (sheet().kind !== 'away' && isButton(event.target))
      event.preventDefault()
  }
  const byKey = () => {
    const now = document.activeElement as HTMLElement | null
    from = now === document.body || place?.contains(now) ? null : now
    controller.bring()
  }
  let unwatch: (() => void) | undefined
  let deafen: (() => void) | undefined
  const mount = (element: HTMLElement) => {
    place = element
    const button = element.querySelector('button')!
    deafen = hearNoteKey(button, deck() ?? null, byKey)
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
    draft = connectDraft(
      props.endpoint + (props.externalKey ?? ''),
      props.reader,
      {
        resume(left, text) {
          // It was kept after all, as the page was left.
          const isKept =
            noteThere(viewer(), left.page)?.note.trim() === text.trim()
          if (isKept) return draft?.write(null)
          controller.resume(left, text)
          // They may have told their page only after it was written.
          controller.place(pageNow())
        },
        clear: controller.clear,
      },
    )
  })
  onCleanup(() => {
    controller.dispose()
    draft?.dispose()
    settled?.()
    unwatch?.()
    deafen?.()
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
        aria-keyshortcuts="M"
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
        <span className="visually-hidden">{name()}</span>
        <Tooltip
          words={sheet().kind === 'away' ? t.toStick : name()}
          shortcut={sheet().kind === 'away' ? 'M' : 'Enter'}
        />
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
          onInput={written}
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
        <p className="paper-row">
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
