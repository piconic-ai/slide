'use client'

import { createSignal, onCleanup } from '@barefootjs/client'
import { menuLift, nextMenuIndex } from '../src/sticky-notes/note-menu'
import type { stickyText } from '../src/sticky-notes/viewer-text'
import {
  STICKY_COLORS,
  noteCount,
  type StickyColor,
} from '../src/sticky-notes/note-rules'

export interface NoteCardProps {
  /** Extra class on the outer column, such as the end card's layout class. */
  className?: string
  /** The radio group's name; unique per page, as both cards can be on one. */
  name: string
  color: StickyColor
  disabled: boolean
  readonly?: boolean
  memoLabel: string
  placeholder: string
  hasNote: boolean
  copyText(): string
  menuLabels: Pick<
    typeof stickyText.en,
    'actions' | 'copy' | 'copied' | 'copyFailed'
  >
  palette: string
  colorNames: Record<StickyColor, string>
  /** The memo's length in characters, for the count near the limit. */
  memoLength: number
  /** The saved message, or '' while nothing has been saved. */
  status: string
  error: string
  closeLabel: string
  /** The list edits in place and ends on a press outside, so it has no button. */
  hideClose?: boolean
  /** The caller's own class on the close button, kept for its layout. */
  closeClass: string
  onMemoInput(event: Event): void
  onMemoBlur(): void
  onMemoClick?(event: Event): void
  onMemoKeyDown?(event: KeyboardEvent): void
  onColor(event: Event, color: StickyColor): void
  onColorPress?(event: Event): void
  onColorKeyDown?(event: KeyboardEvent): void
  onMenuLift?(px: number): void
  onClose(): void
}

/**
 * The note card with its close button below it. The end card and the page
 * note dialog both draw their note with this one component, so the two
 * cannot drift apart.
 */
export function NoteCard(props: NoteCardProps) {
  const [open, setOpen] = createSignal(false)
  const [feedback, setFeedback] = createSignal('')
  let anchor: HTMLElement | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  function trigger() {
    return anchor?.querySelector('button')
  }
  function items() {
    return Array.from(
      anchor?.querySelectorAll<HTMLElement>(
        '[role="menu"] input:enabled, [role="menuitem"]',
      ) ?? [],
    )
  }
  let observer: ResizeObserver | undefined
  function updateLift() {
    const menu = anchor?.querySelector<HTMLElement>('.note-menu')
    const card = anchor?.closest('.note-card')
    const button = trigger()
    if (!open() || !props.onMenuLift || !card || !button || !menu) return
    if (!menu.getClientRects().length) return closeWithoutFocus()

    // Measure the resting position again after a resize or a layout breakpoint.
    props.onMenuLift(0)
    const viewport = window.visualViewport
    const top = viewport?.offsetTop ?? 0
    const bottom = top + (viewport?.height ?? innerHeight)
    const frame = card.closest('.end-card')?.getBoundingClientRect()
    props.onMenuLift(
      menuLift({
        buttonBottom: button.getBoundingClientRect().bottom,
        menuHeight: menu.getBoundingClientRect().height,
        viewportHeight: Math.min(bottom, frame?.bottom ?? bottom),
        cardTop:
          card.getBoundingClientRect().top - Math.max(top, frame?.top ?? top),
        gap: 8,
      }),
    )
  }
  function closeWithoutFocus() {
    observer?.disconnect()
    window.removeEventListener('resize', updateLift)
    window.visualViewport?.removeEventListener('resize', updateLift)
    props.onMenuLift?.(0)
    setOpen(false)
    document.removeEventListener('click', outside, true)
    document.removeEventListener('pointerdown', holdFocus, true)
  }
  function close() {
    closeWithoutFocus()
    trigger()?.focus()
  }
  function holdFocus(event: Event) {
    if (!event.isTrusted) return
    if (!anchor?.contains(event.target as Node)) {
      event.preventDefault()
      event.stopPropagation()
    }
  }
  function outside(event: Event) {
    if (!event.isTrusted || anchor?.contains(event.target as Node)) return
    event.preventDefault()
    event.stopPropagation()
    close()
  }
  function toggle() {
    if (open()) return close()
    setOpen(true)
    document.addEventListener('pointerdown', holdFocus, true)
    document.addEventListener('click', outside, true)
    queueMicrotask(() => {
      if (!open()) return
      if (props.onMenuLift) {
        updateLift()
        if (!open()) return
        observer = new ResizeObserver(updateLift)
        observer.observe(anchor!.querySelector('.note-menu')!)
        window.addEventListener('resize', updateLift)
        window.visualViewport?.addEventListener('resize', updateLift)
      }
      items()[0]?.focus({ preventScroll: true })
    })
  }
  function key(event: KeyboardEvent) {
    if (!open()) return
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close()
    } else if (!event.defaultPrevented) {
      const choices = items()
      const next = nextMenuIndex(
        event.key,
        choices.indexOf(event.target as HTMLElement),
        choices.length,
      )
      if (next === null) return
      event.preventDefault()
      event.stopPropagation()
      choices[next]?.focus()
    }
  }
  function choose(event: Event, choice: StickyColor) {
    props.onColor(event, choice)
    if (open()) close()
  }
  function pressColor(event: Event) {
    props.onColorPress?.(event)
    if (open() && event.defaultPrevented) close()
  }
  async function copy() {
    close()
    try {
      await navigator.clipboard.writeText(props.copyText())
      setFeedback(props.menuLabels.copied)
    } catch {
      setFeedback(props.menuLabels.copyFailed)
    }
    clearTimeout(timer)
    timer = setTimeout(() => setFeedback(''), 2000)
  }
  onCleanup(() => {
    clearTimeout(timer)
    if (open()) closeWithoutFocus()
  })
  return (
    <div className={'note-stack ' + (props.className ?? '')}>
      <div className="note-card" data-color={props.color}>
        <textarea
          aria-label={props.memoLabel}
          placeholder={props.placeholder}
          readonly={props.readonly ?? false}
          disabled={props.disabled}
          onClick={(event: Event) => props.onMemoClick?.(event)}
          onKeyDown={(event: KeyboardEvent) => props.onMemoKeyDown?.(event)}
          onInput={(event: Event) => props.onMemoInput(event)}
          onBlur={() => props.onMemoBlur()}
        />
        <div className="note-card-row">
          <span role="status">{feedback() || props.status}</span>
          <span role="alert">{props.error}</span>
          {noteCount(props.memoLength).text && (
            <span
              className={
                noteCount(props.memoLength).full
                  ? 'note-count note-count-full'
                  : 'note-count'
              }
            >
              {noteCount(props.memoLength).text}
            </span>
          )}
          <div
            className="note-actions"
            ref={(element: HTMLElement) => {
              anchor = element
            }}
            onKeyDown={key}
            onFocusOut={(event: FocusEvent) => {
              if (
                open() &&
                event.relatedTarget &&
                !anchor?.contains(event.relatedTarget as Node)
              ) {
                closeWithoutFocus()
              }
            }}
          >
            <button
              type="button"
              className="note-actions-trigger"
              aria-label={props.menuLabels.actions}
              aria-haspopup="menu"
              aria-expanded={open() ? 'true' : 'false'}
              onClick={toggle}
            >
              ⋯
            </button>
            <div
              className="note-menu"
              role="menu"
              aria-label={props.menuLabels.actions}
              hidden={!open()}
            >
              <div
                className="sticky-colors"
                role="radiogroup"
                aria-label={props.palette}
              >
                {STICKY_COLORS.map((choice) => (
                  <label
                    key={choice}
                    onPointerDown={(event: Event) => pressColor(event)}
                  >
                    <input
                      type="radio"
                      disabled={props.disabled}
                      name={props.name}
                      value={choice}
                      aria-label={props.colorNames[choice]}
                      checked={props.color === choice}
                      onClick={(event: MouseEvent) => choose(event, choice)}
                      onKeyDown={(event: KeyboardEvent) =>
                        props.onColorKeyDown?.(event)
                      }
                    />
                  </label>
                ))}
              </div>
              {props.hasNote && (
                <div>
                  <hr />
                  <button type="button" role="menuitem" onClick={copy}>
                    {props.menuLabels.copy}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
      {!props.hideClose && (
        <button
          className={'note-close ' + props.closeClass}
          type="button"
          aria-label={props.closeLabel}
          onClick={() => props.onClose()}
        >
          <svg aria-hidden="true" viewBox="0 0 16 16">
            <path d="M3 3l10 10M13 3 3 13" />
          </svg>
        </button>
      )}
    </div>
  )
}
