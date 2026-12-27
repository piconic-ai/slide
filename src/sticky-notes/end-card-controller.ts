import { routeOf } from '@/zero/shared'
import type { ViewerDeletes } from './pending-delete'
import { cardPhase, cardSaveEvent, freshCard, type SavedMemo } from './end-card'
import type { loadCardMemo, writeCardMemo } from './end-card-client'
import type { StickyColor } from './note-rules'

export type CardError = '' | 'tooLong' | 'gone' | 'changeError' | 'loadError'
type CardKey = Pick<KeyboardEvent, 'key' | 'isComposing'>
export interface EndCardView {
  deletes(): ViewerDeletes
  open(): boolean
  setOpen(value: boolean): void
  setColor(value: StickyColor): void
  setError(value: CardError): void
  setHasNote(value: boolean): void
  setReady(value: boolean): void
  setSaved(value: boolean): void
  setUrl(value: string): void
  setSlide(value: string): void
}

interface Dependencies<Timer> extends EndCardView {
  url: string
  endpoint: string | null
  page(): { currentSlide?: string; slideTotal?: string }
  schedule(callback: () => void, delay: number): Timer
  cancel(timer: Timer | undefined): void
  write: typeof writeCardMemo
  href(): string
  replace(url: URL): void
  assign(path: string): void
  promptLogin(): void
  notifySaved(): void
  markOpen(value: boolean): void
  setMemo(value: string): void
  load: typeof loadCardMemo
  captureFocus(): () => void
  focusCard(): void
  fullscreen(): boolean
  settled(): Promise<void>
  dialogOpen(): boolean
  listen(
    refresh: () => void,
    escape: (event: CardKey) => void,
    path: string,
  ): () => void
}

export function createEndCardController<Timer>(deps: Dependencies<Timer>) {
  const { open, setOpen, setColor, setError, setSaved, setUrl, setSlide } = deps
  let restoreFocus: (() => void) | undefined
  let dismissed = false
  let returning = false
  let arm: Timer | undefined
  let debounce: Timer | undefined
  let disconnect: (() => void) | undefined
  let unfollow: (() => void) | undefined
  let pending: Promise<void> | undefined
  let ready = false
  let card = { paused: false, state: freshCard(1) }
  let replacement: typeof card | undefined
  /** The note that the card had, while it is being deleted. */
  let taken: { id: string; giveBack(): void } | undefined
  function requireLogin(event: Pick<Event, 'preventDefault'>) {
    if (deps.endpoint) return false
    event.preventDefault()
    deps.promptLogin()
    return true
  }

  function login(page: number | null) {
    const path = new URL(deps.url).pathname + (page === 1 ? '' : '/' + page)
    deps.assign(routeOf('GET /login', { query: { to: path + '?sticky=card' } }))
  }

  function finishWrite(
    session: typeof card,
    sent: typeof card.state.draft,
    outcome: Awaited<ReturnType<typeof writeCardMemo>>,
  ) {
    if (outcome.kind === 'login') {
      login(session.state.page)
      return
    }
    if (outcome.kind !== 'saved') {
      session.state = cardSaveEvent(
        session.state,
        outcome.kind === 'forbidden' ? { kind: 'failed' } : outcome,
      ).state
      if (session === card) {
        deps.setHasNote(session.state.saved !== null)
        setError(outcome.kind === 'gone' ? 'gone' : 'changeError')
      }
      return
    }
    const step = cardSaveEvent(session.state, {
      kind: 'saved',
      value: { ...sent, id: outcome.id },
    })
    session.state = step.state
    if (session === card) deps.setHasNote(true)
    deps.notifySaved()
    if (session === card && step.action.kind === 'none') {
      setError('')
      setSaved(true)
    }
    return step
  }

  async function drain() {
    const session = card
    deps.cancel(debounce)
    if (!deps.endpoint) return
    let step: ReturnType<typeof cardSaveEvent> | undefined = cardSaveEvent(
      session.state,
      { kind: 'flush' },
    )
    while (step) {
      session.state = step.state
      const { action } = step
      if (action.kind === 'error' && session === card) setError('tooLong')
      if (action.kind !== 'create' && action.kind !== 'update') return
      const sent = session.state.draft
      const outcome = await deps.write(deps.endpoint, action)
      if (session.paused) return
      step = finishWrite(session, sent, outcome)
    }
  }
  function flush() {
    if (!ready || card.state.busy) return Promise.resolve()
    const session = card
    const deletion =
      (session === replacement || session.state.draft.note) &&
      deps.deletes().pendingOnPage(session.state.page)
    pending = deletion
      ? deps
          .deletes()
          .commitNow(deletion.id)
          .then(() => {
            if (session === card) return drain()
          })
      : drain()
    return pending
  }
  function edit(note: string, selected: StickyColor) {
    if (!ready) return
    const deletion = deps.deletes().pendingOnPage(card.state.page)
    if (deletion && note) {
      replacement = card
      void deps.deletes().commitNow(deletion.id)
    }
    card.state = cardSaveEvent(card.state, {
      kind: 'edit',
      draft: { note, color: selected },
    }).state
    setColor(selected)
    setSaved(false)
    setError('')
    deps.cancel(debounce)
    debounce = deps.schedule(() => void flush(), 700)
  }
  function showMemo() {
    deps.setHasNote(card.state.saved !== null)
    deps.setMemo(card.state.draft.note)
    setColor(card.state.draft.color)
    setSaved(false)
    setError('')
  }
  function takeOut(saved: SavedMemo) {
    const { page, draft } = card.state
    deps.cancel(debounce)
    card.paused = true
    const empty = { paused: false, state: freshCard(page) }
    card = empty
    showMemo()
    function giveBack() {
      if (card !== empty) return
      const restored = freshCard(page, saved)
      restored.draft =
        empty === replacement
          ? { note: empty.state.draft.note, color: saved.color }
          : draft
      empty.state = restored
      showMemo()
      // A replacement edit already has a save waiting for the deletion.
      if (empty !== replacement) pending = drain()
    }
    taken = { id: saved.id, giveBack }
  }
  /**
   * The note of the card is deleted here, or from its menu beside the slides. Either
   * way the card goes empty, and has the note again if that comes back. A card that is
   * closed asks for it anew when it opens, and has no say in it until then.
   */
  function followDeletes(committedId?: string) {
    const store = deps.deletes()
    const { saved } = card.state
    if (saved && open() && store.isPending(saved.id)) return takeOut(saved)
    if (!taken || store.isPending(taken.id)) return
    const { id, giveBack } = taken
    taken = undefined
    if (id !== committedId) giveBack()
  }
  function remove() {
    const { page, saved } = card.state
    if (!ready || !saved) return
    deps.deletes().remove({ id: saved.id, page })
  }
  function hide() {
    if (!open()) return
    void flush()
    ready = false
    setOpen(false)
    deps.markOpen(false)
    restoreFocus?.()
  }
  function close() {
    dismissed = true
    hide()
  }
  async function load(session: typeof card, endpoint: string, page: number) {
    if (pending) await pending
    const store = deps.deletes()
    const deletion = store.pendingOnPage(page)
    if (deletion) await store.commitNow(deletion.id)
    const result = await deps.load(endpoint, page)
    if (session !== card || !open()) return
    // The card opens by itself, so an ended session only says it cannot load
    // here: the reader is sent to sign in once they try to write.
    if (result.kind !== 'loaded') return setError('loadError')
    deps.setHasNote(result.note !== null)
    session.state = freshCard(page, result.note)
    deps.setMemo(session.state.draft.note)
    setColor(session.state.draft.color)
    ready = true
    deps.setReady(true)
    // It may have been deleted while it was on its way.
    followDeletes()
  }
  function show(page: number) {
    returning = false
    arm = undefined
    card = { paused: false, state: freshCard(page) }
    ready = false
    deps.setHasNote(false)
    deps.setReady(false)
    deps.setMemo('')
    setColor('yellow')
    setError('')
    setSaved(false)
    restoreFocus = deps.captureFocus()
    setOpen(true)
    // A backdrop filter does not blur what a cross-origin frame draws in every
    // browser, so the slides' frame is blurred by the viewer itself too.
    deps.markOpen(true)
    deps.focusCard()
    if (deps.endpoint) void load(card, deps.endpoint, page)
  }
  // The sticky dialog opened during the wait edits the same last-page note:
  // let it finish, and arm again when it closes (the close calls refresh).
  async function showUncovered(page: number) {
    const turn = arm
    if (deps.dialogOpen()) {
      arm = undefined
      return
    }
    await deps.settled()
    if (arm !== turn) return
    arm = undefined
    if (!deps.dialogOpen()) show(page)
  }
  function refresh() {
    const { currentSlide: path, slideTotal } = deps.page()
    const base = new URL(deps.url)
    const page = path === base.pathname ? 1 : Number(path?.split('/').at(-1))
    if (path) {
      setUrl(new URL(path, base).href)
      setSlide(path)
    }
    const phase = deps.fullscreen()
      ? 'hide'
      : cardPhase(page, Number(slideTotal), dismissed, open())
    if (phase === 'hide') {
      deps.cancel(arm)
      arm = undefined
      hide()
    } else if (phase === 'arm' && deps.dialogOpen()) {
      // The second is counted once that is away (F48-AC128).
      deps.cancel(arm)
      arm = undefined
    } else if (phase === 'arm' && arm === undefined) {
      if (returning) show(page)
      else arm = deps.schedule(() => void showUncovered(page), 1000)
    }
  }
  function escape(event: CardKey) {
    if (
      event.key === 'Escape' &&
      !event.isComposing &&
      open() &&
      !deps.dialogOpen()
    )
      close()
  }
  function mount() {
    const address = new URL(deps.href())
    returning = address.searchParams.get('sticky') === 'card'
    if (returning) {
      address.searchParams.delete('sticky')
      deps.replace(address)
    }
    disconnect = deps.listen(refresh, escape, address.pathname)
    if (deps.endpoint) unfollow = deps.deletes().subscribe(followDeletes)
    refresh()
  }
  function cleanup() {
    card = { paused: false, state: freshCard(null) }
    ready = false
    deps.cancel(arm)
    arm = undefined
    deps.cancel(debounce)
    deps.markOpen(false)
    unfollow?.()
    disconnect?.()
  }
  return {
    notePage: () => card.state.page,
    mount,
    cleanup,
    refresh,
    remove,
    escape,
    edit,
    flush,
    close,
    requireLogin,
  }
}
