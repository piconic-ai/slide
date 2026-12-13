import type { ViewerDeletes } from './pending-delete'
import { cardSaveEvent, freshCard, type Memo, type SavedMemo } from './end-card'
import { DEFAULT_STICKY_COLOR, type StickyColor } from './note-rules'
import { centerOver } from './viewer-note'
import type { loadCardMemo, writeCardMemo } from './end-card-client'

type Feedback = '' | 'savedShort' | 'tooLong' | 'forbidden' | 'gone' | 'error'

export function createViewerNoteSession<Timer>(
  page: number | null,
  deps: {
    schedule(callback: () => void, delay: number): Timer
    cancel(timer: Timer | undefined): void
    write(
      action: Parameters<typeof writeCardMemo>[1],
    ): ReturnType<typeof writeCardMemo>
    feedback(value: Feedback): void
    saved?(): void
    login(): void
  },
  existing: SavedMemo | null = null,
) {
  let state = freshCard(page, existing)
  let paused = false
  let timer: Timer | undefined
  let flushing: Promise<void> = Promise.resolve()
  type Step = ReturnType<typeof cardSaveEvent>
  type Result = Awaited<ReturnType<typeof writeCardMemo>>
  function refused(result: Exclude<Result, { kind: 'saved' }>) {
    state = cardSaveEvent(state, {
      kind: result.kind === 'gone' ? 'gone' : 'failed',
    }).state
    if (paused) return
    if (result.kind === 'login') deps.login()
    else deps.feedback(result.kind === 'failed' ? 'error' : result.kind)
  }
  /** Sends the step's write, if any, and returns the step that follows it. */
  async function send(step: Step): Promise<Step | null> {
    state = step.state
    const { action } = step
    if (action.kind === 'error') deps.feedback('tooLong')
    if (action.kind !== 'create' && action.kind !== 'update') return null
    const sent = state.draft
    const result = await deps.write(action)
    if (result.kind !== 'saved') {
      refused(result)
      return null
    }
    const value = { ...sent, id: result.id }
    if (paused) {
      state = { ...state, busy: false, saved: value }
      return null
    }
    const next = cardSaveEvent(state, { kind: 'saved', value })
    deps.saved?.()
    if (next.action.kind === 'none') deps.feedback('savedShort')
    return next
  }
  async function drain() {
    let step: Step | null = cardSaveEvent(state, { kind: 'flush' })
    while (step) step = await send(step)
  }
  function flush() {
    deps.cancel(timer)
    if (paused) return Promise.resolve()
    // A flush while a write is in flight only waits; the running one continues.
    const run = drain()
    flushing = Promise.all([flushing, run]).then(() => {})
    return run
  }
  function edit(draft: Memo) {
    state = cardSaveEvent(state, { kind: 'edit', draft }).state
    deps.feedback('')
    deps.cancel(timer)
    timer = deps.schedule(() => void flush(), 700)
  }
  /** Resolves once the save in flight, if any, has answered. */
  async function settled() {
    let seen: Promise<void>
    do {
      seen = flushing
      await seen
    } while (seen !== flushing)
  }
  return {
    restoreSavedColor() {
      if (state.saved)
        state = {
          ...state,
          draft: { ...state.draft, color: state.saved.color },
        }
      return state.saved?.color
    },
    savedNote: () => state.saved,
    page,
    edit,
    flush,
    settled,
    pause() {
      paused = true
      deps.cancel(timer)
    },
    resume() {
      paused = false
      return flush()
    },
  }
}

interface DialogDependencies<Timer> {
  /** True when the end card already shows this note, so it takes the press. */
  handOff(): boolean
  page(): number | null
  load(page: number | null): ReturnType<typeof loadCardMemo>
  write(
    action: Parameters<typeof writeCardMemo>[1],
  ): ReturnType<typeof writeCardMemo>
  schedule(callback: () => void, delay: number): Timer
  cancel(timer: Timer | undefined): void
  isOpen(): boolean
  deletes(): ViewerDeletes
  close(): void
  showModal(): void
  setHasNote(value: boolean): void
  setReady(value: boolean): void
  setMemo(text: string): void
  setColor(color: StickyColor): void
  setSaved(value: boolean): void
  setMessage(key: Exclude<Feedback, 'savedShort'> | 'loadError'): void
  focusTrigger(): void
  focusMemo(): void
  focusMemoUnlessMoved(): void
  saved(page: number | null): void
  login(): void
}

export function createStickyDialog<Timer>(deps: DialogDependencies<Timer>) {
  // A session exists only once the current page has loaded successfully.
  let session: ReturnType<typeof createViewerNoteSession<Timer>> | undefined
  let version = 0

  function startSession(page: number | null, note: SavedMemo | null) {
    const active = createViewerNoteSession<Timer>(
      page,
      {
        schedule: deps.schedule,
        cancel: deps.cancel,
        write: deps.write,
        login: deps.login,
        saved: () => {
          if (session === active && deps.isOpen()) deps.setHasNote(true)
          deps.saved(page)
        },
        feedback(value) {
          if (session !== active) return
          const error = value === 'savedShort' ? '' : value
          deps.setSaved(value === 'savedShort')
          deps.setMessage(error)
          if (value === 'gone') deps.setHasNote(false)
          if (error && !deps.isOpen()) deps.showModal()
        },
      },
      note,
    )
    return active
  }

  async function open() {
    if (deps.isOpen() || deps.handOff()) return
    await session?.settled()
    if (deps.isOpen() || deps.handOff()) return
    const page = deps.page()
    const loading = ++version
    session = undefined
    deps.setHasNote(false)
    deps.setReady(false)
    deps.setMemo('')
    deps.setColor(DEFAULT_STICKY_COLOR)
    deps.setSaved(false)
    deps.setMessage('')
    deps.focusTrigger()
    deps.showModal()
    deps.focusMemo()
    const store = deps.deletes()
    const deletion = store.pendingOnPage(page)
    if (deletion) await store.commitNow(deletion.id)
    if (version !== loading || !deps.isOpen()) return
    const result = await deps.load(page)
    if (version !== loading || !deps.isOpen()) return
    if (result.kind === 'login') return deps.login()
    if (result.kind === 'failed') return deps.setMessage('loadError')
    deps.setHasNote(result.note !== null)
    session = startSession(page, result.note)
    deps.setMemo(result.note?.note ?? '')
    deps.setColor(result.note?.color ?? DEFAULT_STICKY_COLOR)
    deps.setReady(true)
    deps.focusMemoUnlessMoved()
  }

  function edit(note: string, color: StickyColor) {
    if (!session) return
    deps.setColor(color)
    session.edit({ note, color })
  }

  function closed() {
    deps.focusTrigger()
    if (!deps.isOpen()) void session?.flush()
  }

  return {
    open,
    edit,
    closed,
    settled: () => session?.settled() ?? Promise.resolve(),
    remove() {
      const active = session
      const note = active?.savedNote()
      if (!active || !note) return
      active.pause()
      deps.setHasNote(false)
      deps.deletes().remove({
        id: note.id,
        page: active.page,
        restore() {
          if (session === active && deps.page() === active.page)
            deps.setHasNote(true)
          void active.resume()
        },
      })
      deps.close()
    },
    flush: () => session?.flush(),
    cancel: () => {
      version++
    },
  }
}

interface Rect {
  left: number
  top: number
  width: number
  height: number
}

/** Places the open note over the middle of the slide on a wide screen. */
export function createNotePlacement(deps: {
  isOpen(): boolean
  wide(): boolean
  stage(): Rect | undefined
  card(): Rect
  view(): { width: number; height: number }
  put(at: Placement | null): void
}) {
  return function place() {
    const stage = deps.isOpen() && deps.wide() ? deps.stage() : undefined
    if (!stage) return deps.put(null)
    deps.put(centerOver(stage, deps.card(), deps.view()))
  }
}

/**
 * Closes the note only for a press that both starts and ends on the backdrop.
 * A drag between the card and the backdrop, either way, leaves it open: the
 * click then lands on the common ancestor, so the release is read on its own.
 */
export function createBackdropPress<Press>(
  onBackdrop: (press: Press) => boolean,
  close: () => void,
) {
  let startedOutside = false
  let endedOutside = false
  return {
    down(press: Press) {
      startedOutside = onBackdrop(press)
      endedOutside = false
    },
    up(press: Press) {
      endedOutside = onBackdrop(press)
    },
    click(press: Press) {
      if (startedOutside && endedOutside && onBackdrop(press)) close()
      startedOutside = endedOutside = false
    },
  }
}

type Placement = { left: number; top: number }

/** Writes a placement onto the dialog, or clears it to fall back to centring. */
export function putPlacement(
  box: {
    toggleAttribute(name: string, force: boolean): void
    style: { setProperty(name: string, value: string): void }
  },
  at: Placement | null,
) {
  box.toggleAttribute('data-placed', Boolean(at))
  if (!at) return
  for (const side of ['left', 'top'] as const)
    box.style.setProperty('--sticky-' + side, at[side] + 'px')
}

/**
 * The end card already holds the last page's note: move into its memo rather
 * than open a second card over it. Returns whether the end card took over.
 */
export function handOffToEndCard(
  viewer:
    | {
        hasAttribute(name: string): boolean
        querySelector(selector: string): { focus(): void } | null
      }
    | null
    | undefined,
) {
  if (!viewer?.hasAttribute('data-end-card-open')) return false
  // While its memo is still loading (disabled), focus the card itself.
  ;(
    viewer.querySelector('.end-card textarea:not([disabled])') ??
    viewer.querySelector('.end-card')
  )?.focus()
  return true
}

/**
 * Focuses the memo once it can be written, unless the reader has already
 * moved on from the close button to something else in the dialog.
 */
export function focusUnlessMoved<Here>(
  dialog: { contains(node: Here | null): boolean },
  here: (Here & { classList: { contains(name: string): boolean } }) | null,
  memo: { focus(): void },
) {
  if (!dialog.contains(here) || here?.classList.contains('sticky-close'))
    memo.focus()
}

export function createOpenAtPage<Timer>(deps: {
  currentPage(): number | null
  open(): void
  schedule(callback: () => void, delay: number): Timer
  cancel(timer: Timer): void
}) {
  let pending: { page: number; timer: Timer } | undefined
  function clear() {
    if (pending) deps.cancel(pending.timer)
    pending = undefined
  }
  return {
    request(page: number) {
      clear()
      if (page === deps.currentPage()) return deps.open()
      pending = { page, timer: deps.schedule(clear, 3000) }
    },
    pageChanged() {
      if (!pending || pending.page !== deps.currentPage()) return
      clear()
      deps.open()
    },
    dispose: clear,
  }
}
