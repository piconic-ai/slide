import { routeOf } from '@/zero/shared'
import type { createCardMemo } from './card-memo-controller'
import { cardPhase } from './end-card'

type CardKey = Pick<KeyboardEvent, 'key' | 'isComposing'>
export interface EndCardView {
  open(): boolean
  setOpen(value: boolean): void
  setUrl(value: string): void
  setSlide(value: string): void
}

interface Dependencies<Timer> extends EndCardView {
  url: string
  isSignedIn: boolean
  /** What is written on it. */
  memo: Pick<ReturnType<typeof createCardMemo>, 'open' | 'close' | 'dispose'>
  page(): { currentSlide?: string; slideTotal?: string }
  schedule(callback: () => void, delay: number): Timer
  cancel(timer: Timer | undefined): void
  href(): string
  replace(url: URL): void
  assign(path: string): void
  promptLogin(): void
  markOpen(value: boolean): void
  captureFocus(): () => void
  focusCard(): void
  fullscreen(): boolean
  settled(): Promise<void>
  dialogOpen(): boolean
  isSheetOut(): boolean
  /** Something was given up on the sheet that can still be had back. */
  isOffered(): boolean
  listen(
    refresh: () => void,
    escape: (event: CardKey) => void,
    path: string,
  ): () => void
}

/** When the card of the last page is out (F48-AC33, F48-AC38, F48-AC139). */
export function createEndCardController<Timer>(deps: Dependencies<Timer>) {
  const { open, setOpen, setUrl, setSlide } = deps
  let restoreFocus: (() => void) | undefined
  let dismissed = false
  let returning = false
  let arm: Timer | undefined
  let disconnect: (() => void) | undefined
  let page: number | null = null

  function requireLogin(event: Pick<Event, 'preventDefault'>) {
    if (deps.isSignedIn) return false
    event.preventDefault()
    deps.promptLogin()
    return true
  }
  /** The session has ended: signed in, one is back on the card. */
  function login() {
    const path = new URL(deps.url).pathname + (page === 1 ? '' : '/' + page)
    deps.assign(routeOf('GET /login', { query: { to: path + '?sticky=card' } }))
  }

  function hide() {
    if (!open()) return
    if (deps.isSignedIn) void deps.memo.close()
    setOpen(false)
    restoreFocus?.()
    // Last: a sheet may come out that waited for this, and takes the focus.
    deps.markOpen(false)
  }
  function close() {
    dismissed = true
    hide()
  }
  function show(at: number) {
    returning = false
    arm = undefined
    page = at
    restoreFocus = deps.captureFocus()
    setOpen(true)
    // A backdrop filter does not blur what a cross-origin frame draws in every
    // browser, so the slides' frame is blurred by the viewer itself too.
    deps.markOpen(true)
    deps.focusCard()
    if (deps.isSignedIn) deps.memo.open(at)
  }
  const isBusy = () =>
    deps.dialogOpen() || deps.isSheetOut() || deps.isOffered()
  // Whatever lies over the slides once the second is over goes first: the card counts
  // anew when that is away (the close calls refresh).
  async function showUncovered(at: number) {
    const turn = arm
    if (isBusy()) {
      arm = undefined
      return
    }
    await deps.settled()
    if (arm !== turn) return
    arm = undefined
    if (!isBusy()) show(at)
  }
  function refresh() {
    const { currentSlide: path, slideTotal } = deps.page()
    const base = new URL(deps.url)
    const at = path === base.pathname ? 1 : Number(path?.split('/').at(-1))
    if (path) {
      setUrl(new URL(path, base).href)
      setSlide(path)
    }
    const phase = deps.fullscreen()
      ? 'hide'
      : cardPhase(at, Number(slideTotal), dismissed, open())
    if (phase === 'hide') {
      deps.cancel(arm)
      arm = undefined
      hide()
    } else if (phase === 'arm' && isBusy()) {
      // The second is counted once that is over (F48-AC139).
      deps.cancel(arm)
      arm = undefined
    } else if (phase === 'arm' && arm === undefined) {
      if (returning) show(at)
      else arm = deps.schedule(() => void showUncovered(at), 1000)
    }
  }
  function escape(event: CardKey) {
    if (
      event.key === 'Escape' &&
      !event.isComposing &&
      open() &&
      !deps.dialogOpen() &&
      !deps.isSheetOut()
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
    arm = undefined
    deps.memo.dispose()
    deps.markOpen(false)
    disconnect?.()
  }
  return { mount, cleanup, refresh, escape, close, login, requireLogin }
}
