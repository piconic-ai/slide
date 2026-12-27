import { routeOf } from '@/zero/shared'
import {
  focusListMemo,
  freeNoteRoom,
  holdNoteRoom,
  placeListEditor,
  placeListMenu,
  placeOpenNotes,
} from './list-note-dom'
import type { PendingEntry } from './pending-delete'
import type { SavedMemo } from './end-card'
import type { writeCardMemo } from './end-card-client'
import { isLongMemo, type StickyColor } from './note-rules'
import { createViewerNoteSession } from './viewer-note-controller'
import { stickyText } from './viewer-text'
import type { Lang } from '../site/i18n'

export function createListNoteController<Timer>(
  initial: SavedMemo,
  lang: Lang,
  view: {
    schedule(callback: () => void, delay: number): Timer
    cancel(timer: Timer | undefined): void
    patch(
      action: Extract<Parameters<typeof writeCardMemo>[1], { kind: 'update' }>,
      options: Pick<RequestInit, 'keepalive'>,
    ): ReturnType<typeof writeCardMemo>
    path(): string
    assign(path: string): void
    open(): boolean
    setOpen(value: boolean): void
    memo(): string
    setMemo(value: string): void
    color(): StickyColor
    setColor(value: StickyColor): void
    setGone(value: boolean): void
    setStatus(text: string): void
    setError(text: string): void
    focusMemo(): void
    focusTrigger(): void
    /** Whether the node is inside this note, its memo, colours and all. */
    contains(target: EventTarget | null): boolean
  },
) {
  const t = stickyText[lang]
  let edited = false
  // A save that failed keeps the note open, so the failure is not walked away from.
  let failed = false
  let hidden = false
  let leaving = false
  const session = createViewerNoteSession<Timer>(
    null,
    {
      schedule: view.schedule,
      cancel: view.cancel,
      write: (action) =>
        action.kind === 'update'
          ? view.patch(action, { keepalive: true })
          : Promise.resolve({ kind: 'gone' }),
      login() {
        if (!hidden)
          view.assign(routeOf('GET /login', { query: { to: view.path() } }))
      },
      feedback(key) {
        if (hidden) return
        view.setStatus(edited && key === 'savedShort' ? t.savedShort : '')
        failed = key === 'error' || key === 'forbidden' || key === 'tooLong'
        if (failed && !view.open()) {
          const color = session.restoreSavedColor()
          if (color) view.setColor(color)
        }
        if (key === 'gone') view.setGone(true)
        switch (key) {
          case 'error':
            return view.setError(t.changeError)
          case 'forbidden':
            return view.setError(t.changeForbidden)
          case 'gone':
          case 'tooLong':
            return view.setError(t[key])
          default:
            return view.setError('')
        }
      },
    },
    initial,
  )

  function edit() {
    edited = true
    leaving = false
    session.edit({ note: view.memo(), color: view.color() })
  }
  /**
   * Ends editing once the save has answered: a failed save holds the note open
   * (a press outside tries it again), unless the close is forced (Escape).
   */
  function leave(force = false) {
    void session.flush()
    if (force) {
      leaving = false
      view.setOpen(false)
      return
    }
    leaving = true
    void session.settled().then(() => {
      if (leaving && !failed && view.open()) {
        leaving = false
        view.setOpen(false)
      }
    })
  }
  function close() {
    leave(true)
    view.focusTrigger()
  }
  // A press outside ends editing only once the click lands: closing at the
  // pointer-down would shrink the note and move the thing being pressed.
  let pressing = false
  let focusInside = false
  let pressedOutside = false
  /** Focus moved outside without a pointer (the keyboard): stop at once. */
  function focusOutside(target: EventTarget | null) {
    if (view.contains(target)) {
      focusInside = true
      leaving = false
    } else if (focusInside && !pressing && view.open()) {
      // Once per time the focus leaves, not for every stop after it.
      focusInside = false
      leave()
    }
  }
  function press(target: EventTarget | null) {
    pressing = true
    pressedOutside = view.open() && !view.contains(target)
    if (view.contains(target)) leaving = false
  }
  function clicked() {
    if (pressedOutside && view.open()) leave()
    pressedOutside = false
  }
  return {
    hideForDelete() {
      hidden = true
      leaving = false
      session.pause()
      view.setOpen(false)
      return () => {
        hidden = false
        void session.resume()
      }
    },
    show() {
      edited = false
      leaving = false
      view.setStatus('')
      view.setOpen(true)
      view.focusMemo()
    },
    close,
    key(event: Pick<KeyboardEvent, 'key' | 'isComposing'>) {
      if (view.open() && event.key === 'Escape' && !event.isComposing) close()
    },
    input(value: string) {
      view.setMemo(value)
      edit()
    },
    choose(color: StickyColor) {
      view.setColor(color)
      edit()
      void session.flush()
    },
    flush: session.flush,
    listen(
      page: EventTarget,
      doc: EventTarget & Pick<Document, 'visibilityState'>,
    ) {
      const visibility = () => {
        if (doc.visibilityState === 'hidden') void session.flush()
      }
      page.addEventListener('pagehide', session.flush)
      doc.addEventListener('visibilitychange', visibility)
      const down = (event: Event) => press(event.target)
      const up = () => {
        pressing = false
      }
      const focus = (event: Event) => focusOutside(event.target)
      doc.addEventListener('pointerdown', down)
      doc.addEventListener('pointerup', up)
      doc.addEventListener('pointercancel', up)
      doc.addEventListener('click', clicked)
      doc.addEventListener('focusin', focus)
      return () => {
        page.removeEventListener('pagehide', session.flush)
        doc.removeEventListener('visibilitychange', visibility)
        doc.removeEventListener('pointerdown', down)
        doc.removeEventListener('pointerup', up)
        doc.removeEventListener('pointercancel', up)
        doc.removeEventListener('click', clicked)
        doc.removeEventListener('focusin', focus)
      }
    },
  }
}

type NoteSignals = Pick<
  Parameters<typeof createListNoteController>[2],
  | 'open'
  | 'setOpen'
  | 'memo'
  | 'setMemo'
  | 'color'
  | 'setColor'
  | 'setGone'
  | 'setStatus'
  | 'setError'
>

export function bindListNote(
  props: SavedMemo & { lang: Lang; page: number | null },
  signals: NoteSignals,
  write: typeof writeCardMemo,
  env: Pick<
    typeof globalThis,
    'window' | 'document' | 'location' | 'fetch' | 'queueMicrotask'
  > = globalThis,
) {
  let root: HTMLElement | undefined
  const entryOf = () => root?.closest<HTMLElement>('.note-entry')
  // The memo as the list shows it, which is not what is being written.
  let shown = props.note
  const controller = createListNoteController<number>(props, props.lang, {
    ...signals,
    setOpen(open) {
      if (open) placeListEditor(entryOf())
      else {
        // It still has the size of what it showed before.
        holdNoteRoom(entryOf())
        shown = signals.memo()
      }
      signals.setOpen(open)
    },
    schedule: (callback, delay) => env.window.setTimeout(callback, delay),
    cancel: (timer) => env.window.clearTimeout(timer),
    patch: (action, options) =>
      write('', action, env.fetch, undefined, options),
    path: () => env.location.pathname + env.location.search,
    assign: (path) => env.location.assign(path),
    setColor(selected) {
      const entry = entryOf()
      if (entry) entry.dataset.color = selected
      signals.setColor(selected)
    },
    focusMemo: () =>
      env.queueMicrotask(() => {
        focusListMemo(root?.querySelector('textarea'), signals.memo())
      }),
    focusTrigger: () =>
      env.queueMicrotask(() =>
        root?.querySelector<HTMLButtonElement>('.note-memo')?.focus(),
      ),
    contains: (target) => !!target && !!root?.contains(target as Node),
  })
  return {
    ...controller,
    /** The menu was opened, or the screen changed under it. */
    placeMenu: () => placeListMenu(root),
    remove(enqueue: (entry: PendingEntry) => void) {
      const entry = entryOf()
      if (!entry || entry.hidden) return
      const resume = controller.hideForDelete()
      entry.hidden = true
      placeOpenNotes(entry)
      enqueue({
        id: props.id,
        page: props.page,
        restore() {
          entry.hidden = false
          placeOpenNotes(entry)
          resume()
        },
      })
    },
    /** Starts the page listeners; returns the undo (nothing outside a window). */
    connect() {
      const { window: page } = env
      if (!page) return
      let width = page.innerWidth
      const resized = () => {
        const entry = entryOf()
        // A phone tells of its keyboard, too, which leaves the list as it is.
        if (page.innerWidth !== width) {
          width = page.innerWidth
          freeNoteRoom(entry)
          entry?.toggleAttribute('data-long', isLongMemo(shown))
        }
        if (signals.open()) placeListEditor(entry)
      }
      const ignore = controller.listen(page, env.document)
      page.addEventListener('resize', resized)
      return () => {
        ignore()
        page.removeEventListener('resize', resized)
      }
    },
    rootRef(element: HTMLElement) {
      root = element
    },
    memoInput(event: Event) {
      controller.input((event.target as HTMLTextAreaElement).value)
    },
    selectColor(_: Event, selected: StickyColor) {
      controller.choose(selected)
    },
  }
}
