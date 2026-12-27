'use client'

import { createSignal, onCleanup } from '@barefootjs/client'
import { createNoteMenuController } from '../src/sticky-notes/note-menu-controller'
import { createNoteMenuDom } from '../src/sticky-notes/note-menu-dom'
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
  editor:
    | {
        mode: 'preview'
        editLabel: string
        onEdit(): void
        /** Where on its slides the note is. */
        page: Readonly<{ label: string; href: string }>
      }
    | { mode: 'editing' }
  hasNote: boolean
  copyText(): string
  menuLabels: Pick<
    typeof stickyText.en,
    'actions' | 'copy' | 'copied' | 'copyFailed' | 'deleteNote'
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
  onDelete?(): void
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
  const menu = createNoteMenuController({
    open,
    setOpen,
    setFeedback,
    ...createNoteMenuDom(() => anchor),
    get onMenuLift() {
      return props.onMenuLift
    },
    onColor: (event: Event, choice) => props.onColor(event, choice),
    onColorPress: (event: Event) => props.onColorPress?.(event),
    onDelete: () => props.onDelete?.(),
    copyText: () => props.copyText(),
    labels: () => props.menuLabels,
  })
  onCleanup(() => menu.cleanup())
  return (
    <div className={'note-stack ' + (props.className ?? '')}>
      <div className="note-card" data-color={props.color}>
        <textarea
          hidden={props.editor.mode === 'preview'}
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
          <span role="status">
            {feedback() ||
              (props.editor.mode === 'preview' ? '' : props.status)}
          </span>
          <span role="alert">{props.error}</span>
          {props.editor.mode === 'editing' &&
            noteCount(props.memoLength).text && (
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
            // A press leaves the focus where it is. Safari gives it to the card
            // around the menu instead of to what was pressed, and the menu would
            // close before the click that chooses.
            onMouseDown={(event: MouseEvent) => event.preventDefault()}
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
                  {props.editor.mode === 'preview' && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        menu.closeWithoutFocus()
                        if (props.editor.mode === 'preview')
                          props.editor.onEdit()
                      }}
                    >
                      {props.editor.editLabel}
                    </button>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => menu.copy()}
                  >
                    {props.menuLabels.copy}
                  </button>
                  {props.editor.mode === 'preview' && (
                    <a
                      role="menuitem"
                      href={props.editor.page.href}
                      onClick={() => menu.close()}
                    >
                      {props.editor.page.label}
                    </a>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    className="note-delete"
                    onClick={() => menu.remove()}
                  >
                    <svg
                      aria-hidden="true"
                      width="16"
                      height="16"
                      viewBox="0 0 16 16"
                      fill="none"
                      stroke="currentColor"
                    >
                      <path d="M2 4h12M6 4V2h4v2M4 4l1 10h6l1-10M7 6v6m2-6v6" />
                    </svg>
                    {props.menuLabels.deleteNote}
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
