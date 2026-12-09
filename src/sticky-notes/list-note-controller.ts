import type { SavedMemo } from './end-card'
import type { writeCardMemo } from './end-card-client'
import type { StickyColor } from './note-rules'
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
      login: () => view.assign('/login?to=' + encodeURIComponent(view.path())),
      feedback(key) {
        view.setStatus(edited && key === 'savedShort' ? t.savedShort : '')
        failed = key === 'error' || key === 'forbidden' || key === 'tooLong'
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
  /** Ends editing; a failed save holds it open unless it is forced (Escape). */
  function leave(force = false) {
    const run = session.flush()
    if (force || !failed) {
      leaving = false
      view.setOpen(false)
      return
    }
    // The save is tried again; if it goes through, the note can close.
    leaving = true
    void run.then(() => {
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
  let pressedOutside = false
  /** Focus moved outside without a pointer (the keyboard): stop at once. */
  function focusOutside(target: EventTarget | null) {
    if (!pressing && view.open() && !view.contains(target)) leave()
  }
  function press(target: EventTarget | null) {
    pressing = true
    pressedOutside = view.open() && !view.contains(target)
  }
  function clicked() {
    if (pressedOutside && view.open()) leave()
    pressedOutside = false
  }
  return {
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
  props: SavedMemo & { lang: Lang },
  signals: NoteSignals,
  write: typeof writeCardMemo,
  env: Pick<
    typeof globalThis,
    'window' | 'document' | 'location' | 'fetch' | 'queueMicrotask'
  > = globalThis,
) {
  let root: HTMLElement | undefined
  const controller = createListNoteController<number>(props, props.lang, {
    ...signals,
    schedule: (callback, delay) => env.window.setTimeout(callback, delay),
    cancel: (timer) => env.window.clearTimeout(timer),
    patch: (action, options) =>
      write('', action, env.fetch, undefined, options),
    path: () => env.location.pathname + env.location.search,
    assign: (path) => env.location.assign(path),
    setColor(selected) {
      root
        ?.closest('.note-entry')
        ?.classList.replace('note-' + signals.color(), 'note-' + selected)
      signals.setColor(selected)
    },
    focusMemo: () =>
      env.queueMicrotask(() => {
        const field = root?.querySelector('textarea')
        if (field) {
          field.value = signals.memo()
          field.focus()
        }
      }),
    focusTrigger: () =>
      env.queueMicrotask(() =>
        root?.querySelector<HTMLButtonElement>('.note-memo')?.focus(),
      ),
    contains: (target) => !!target && !!root?.contains(target as Node),
  })
  return {
    ...controller,
    /** Starts the page listeners; returns the undo (nothing outside a window). */
    connect() {
      return env.window
        ? controller.listen(env.window, env.document)
        : undefined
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
