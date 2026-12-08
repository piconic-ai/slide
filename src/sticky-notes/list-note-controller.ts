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
  },
) {
  const t = stickyText[lang]
  let edited = false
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
    session.edit({ note: view.memo(), color: view.color() })
  }
  function close() {
    void session.flush()
    view.setOpen(false)
    view.focusTrigger()
  }
  return {
    show() {
      edited = false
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
      return () => {
        page.removeEventListener('pagehide', session.flush)
        doc.removeEventListener('visibilitychange', visibility)
      }
    },
  }
}
