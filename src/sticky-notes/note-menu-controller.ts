import { menuLift, nextMenuIndex } from './note-menu'
import type { StickyColor } from './note-rules'

type Press = Pick<
  Event,
  'target' | 'isTrusted' | 'preventDefault' | 'stopPropagation'
>
type Key = Pick<
  KeyboardEvent,
  'target' | 'key' | 'defaultPrevented' | 'preventDefault' | 'stopPropagation'
>
type Focusable = Pick<HTMLElement, 'focus'>
type ColorEvent = Pick<Event, 'defaultPrevented'>
interface Dependencies<Timer, E extends ColorEvent> {
  open(): boolean
  setOpen(value: boolean): void
  setFeedback(value: string): void
  trigger(): Focusable | null | undefined
  items(): Focusable[]
  contains(target: EventTarget | null): boolean
  listen(hold: (e: Press) => void, outside: (e: Press) => void): () => void
  defer(callback: () => void): void
  watchResize(callback: () => void): () => void
  onMenuLift?: (px: number) => void
  menuVisible(): boolean
  bounds(): Parameters<typeof menuLift>[0] | undefined
  reveal(): void
  settle(): void
  onColor(event: E, color: StickyColor): void
  onColorPress(event: E): void
  onDelete(): void
  copyText(): string
  writeClipboard(text: string): Promise<void>
  labels(): { copied: string; copyFailed: string }
  schedule(callback: () => void, delay: number): Timer
  cancel(timer: Timer | undefined): void
}

export function createNoteMenuController<Timer, E extends ColorEvent>(
  deps: Dependencies<Timer, E>,
) {
  let timer: Timer | undefined
  let disconnect: (() => void) | undefined
  let stopResize: (() => void) | undefined

  function closeWithoutFocus() {
    stopResize?.()
    stopResize = undefined
    deps.onMenuLift?.(0)
    deps.settle()
    deps.setOpen(false)
    disconnect?.()
    disconnect = undefined
  }

  function close() {
    closeWithoutFocus()
    deps.trigger()?.focus()
  }

  function updateLift() {
    if (!deps.open() || !deps.onMenuLift) return
    if (!deps.menuVisible()) return closeWithoutFocus()
    deps.onMenuLift(0)
    const bounds = deps.bounds()
    if (bounds) deps.onMenuLift(menuLift(bounds))
    deps.reveal()
  }

  function holdFocus(event: Press) {
    if (!event.isTrusted || deps.contains(event.target)) return false
    event.preventDefault()
    event.stopPropagation()
    return true
  }

  function outside(event: Press) {
    if (holdFocus(event)) close()
  }

  function toggle() {
    if (deps.open()) return close()
    deps.setOpen(true)
    const unlisten = deps.listen(holdFocus, outside)
    disconnect = unlisten
    deps.defer(() => {
      if (disconnect !== unlisten) return
      if (deps.onMenuLift) {
        updateLift()
        if (!deps.open()) return
        stopResize = deps.watchResize(updateLift)
      }
      // Where nothing can be chosen yet, the keys still have to reach the menu.
      const first = deps.items()[0] ?? deps.trigger()
      first?.focus({ preventScroll: true })
    })
  }

  function key(event: Key) {
    if (!deps.open()) return
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close()
    } else if (!event.defaultPrevented) {
      const choices = deps.items()
      const index = choices.findIndex((choice) =>
        Object.is(choice, event.target),
      )
      const next = nextMenuIndex(event.key, index, choices.length)
      if (next === null) return
      event.preventDefault()
      event.stopPropagation()
      choices[next].focus()
    }
  }

  function focusOut(event: Pick<FocusEvent, 'relatedTarget'>) {
    if (
      deps.open() &&
      event.relatedTarget &&
      !deps.contains(event.relatedTarget)
    )
      closeWithoutFocus()
  }

  function choose(event: E, choice: StickyColor) {
    deps.onColor(event, choice)
    if (deps.open()) close()
  }

  function pressColor(event: E) {
    deps.onColorPress(event)
    if (deps.open() && event.defaultPrevented) close()
  }

  async function copy() {
    close()
    try {
      await deps.writeClipboard(deps.copyText())
      deps.setFeedback(deps.labels().copied)
    } catch {
      deps.setFeedback(deps.labels().copyFailed)
    }
    deps.cancel(timer)
    timer = deps.schedule(() => deps.setFeedback(''), 2000)
  }

  function cleanup() {
    deps.cancel(timer)
    if (deps.open()) closeWithoutFocus()
  }
  return {
    toggle,
    key,
    choose,
    pressColor,
    remove() {
      closeWithoutFocus()
      deps.onDelete()
    },
    copy,
    outside,
    holdFocus,
    updateLift,
    close,
    closeWithoutFocus,
    cleanup,
    focusOut,
  }
}
