'use client'

import { createSignal, onCleanup } from '@barefootjs/client'
import { createNoteMenuController } from '../src/sticky-notes/note-menu-controller'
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
  const menuElement = () => anchor?.querySelector<HTMLElement>('.note-menu')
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
  const menu = createNoteMenuController({
    open,
    setOpen,
    setFeedback,
    trigger,
    items,
    contains: (target) => !!anchor?.contains(target as Node),
    defer: (callback) => queueMicrotask(callback),
    listen(hold, outside) {
      document.addEventListener('pointerdown', hold, true)
      document.addEventListener('click', outside, true)
      return () => {
        document.removeEventListener('pointerdown', hold, true)
        document.removeEventListener('click', outside, true)
      }
    },
    watchResize(update) {
      const observer = new ResizeObserver(update)
      const element = menuElement()
      if (element) observer.observe(element)
      window.addEventListener('resize', update)
      window.visualViewport?.addEventListener('resize', update)
      return () => {
        observer.disconnect()
        window.removeEventListener('resize', update)
        window.visualViewport?.removeEventListener('resize', update)
      }
    },
    get onMenuLift() {
      return props.onMenuLift
    },
    menuVisible: () => !!menuElement()?.getClientRects().length,
    bounds() {
      const button = trigger()
      const element = menuElement()
      const card = anchor?.closest('.note-card')
      if (!button || !element || !card) return
      const viewport = window.visualViewport
      const top = viewport?.offsetTop ?? 0
      const bottom = top + (viewport?.height ?? innerHeight)
      const frame = card.closest('.end-card')?.getBoundingClientRect()
      return {
        buttonBottom: button.getBoundingClientRect().bottom,
        menuHeight: element.getBoundingClientRect().height,
        viewportHeight: Math.min(bottom, frame?.bottom ?? bottom),
        cardTop:
          card.getBoundingClientRect().top - Math.max(top, frame?.top ?? top),
        gap: 8,
      }
    },
    onColor: (event: Event, choice) => props.onColor(event, choice),
    onColorPress: (event: Event) => props.onColorPress?.(event),
    copyText: () => props.copyText(),
    writeClipboard: (text) => navigator.clipboard.writeText(text),
    labels: () => props.menuLabels,
    schedule: (callback, delay) => setTimeout(callback, delay),
    cancel: (timer: ReturnType<typeof setTimeout> | undefined) =>
      clearTimeout(timer),
  })
  onCleanup(() => menu.cleanup())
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
            onKeyDown={(event: KeyboardEvent) => menu.key(event)}
            onFocusOut={(event: FocusEvent) => menu.focusOut(event)}
          >
            <button
              type="button"
              className="note-actions-trigger"
              aria-label={props.menuLabels.actions}
              aria-haspopup="menu"
              aria-expanded={open() ? 'true' : 'false'}
              onClick={() => menu.toggle()}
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
                    onPointerDown={(event: Event) => menu.pressColor(event)}
                  >
                    <input
                      type="radio"
                      disabled={props.disabled}
                      name={props.name}
                      value={choice}
                      aria-label={props.colorNames[choice]}
                      checked={props.color === choice}
                      onClick={(event: MouseEvent) =>
                        menu.choose(event, choice)
                      }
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
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => menu.copy()}
                  >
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
