import { cardPhase, cardSaveEvent, freshCard } from './end-card'
import type { writeCardMemo } from './end-card-client'
import type { StickyColor } from './note-rules'

export type CardError = '' | 'tooLong' | 'gone' | 'changeError'
type CardKey = Pick<KeyboardEvent, 'key' | 'isComposing'>
export interface EndCardView {
  open(): boolean
  setOpen(value: boolean): void
  setColor(value: StickyColor): void
  setError(value: CardError): void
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
  resetMemo(): void
  captureFocus(): () => void
  focusCard(): void
  fullscreen(): boolean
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
  let card = { state: freshCard(1) }
  function requireLogin(event: Pick<Event, 'preventDefault'>) {
    if (deps.endpoint) return false
    event.preventDefault()
    deps.promptLogin()
    return true
  }

  function finishWrite(
    session: typeof card,
    sent: typeof card.state.draft,
    outcome: Awaited<ReturnType<typeof writeCardMemo>>,
  ) {
    if (outcome.kind === 'login') {
      const page = session.state.page
      const path = new URL(deps.url).pathname + (page === 1 ? '' : '/' + page)
      deps.assign('/login?to=' + encodeURIComponent(path + '?sticky=card'))
      return
    }
    if (outcome.kind !== 'saved') {
      session.state = cardSaveEvent(
        session.state,
        outcome.kind === 'forbidden' ? { kind: 'failed' } : outcome,
      ).state
      if (session === card)
        setError(outcome.kind === 'gone' ? 'gone' : 'changeError')
      return
    }
    const step = cardSaveEvent(session.state, {
      kind: 'saved',
      value: { ...sent, id: outcome.id },
    })
    session.state = step.state
    deps.notifySaved()
    if (session === card && step.action.kind === 'none') {
      setError('')
      setSaved(true)
    }
    return step
  }

  async function flush() {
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
      step = finishWrite(session, sent, await deps.write(deps.endpoint, action))
    }
  }
  function edit(note: string, selected: StickyColor) {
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
  function hide() {
    if (!open()) return
    void flush()
    setOpen(false)
    deps.markOpen(false)
    restoreFocus?.()
  }
  function close() {
    dismissed = true
    hide()
  }
  function show(page: number) {
    returning = false
    arm = undefined
    card = { state: freshCard(page) }
    deps.resetMemo()
    setColor('yellow')
    setError('')
    setSaved(false)
    restoreFocus = deps.captureFocus()
    setOpen(true)
    // A backdrop filter does not blur what a cross-origin frame draws in every
    // browser, so the slides' frame is blurred by the viewer itself too.
    deps.markOpen(true)
    deps.focusCard()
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
    } else if (phase === 'arm' && arm === undefined) {
      if (returning) show(page)
      else arm = deps.schedule(() => show(page), 1000)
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
    refresh()
  }
  function cleanup() {
    deps.cancel(arm)
    deps.cancel(debounce)
    deps.markOpen(false)
    disconnect?.()
  }
  return { mount, cleanup, refresh, escape, edit, flush, close, requireLogin }
}
