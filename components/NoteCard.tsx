'use client'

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
  onClose(): void
}

/**
 * The note card with its close button below it. The end card and the page
 * note dialog both draw their note with this one component, so the two
 * cannot drift apart.
 */
export function NoteCard(props: NoteCardProps) {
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
          <div
            className="sticky-colors"
            role="radiogroup"
            aria-label={props.palette}
          >
            {STICKY_COLORS.map((choice) => (
              <label
                key={choice}
                onPointerDown={(event: Event) => props.onColorPress?.(event)}
              >
                <input
                  type="radio"
                  disabled={props.disabled}
                  name={props.name}
                  value={choice}
                  aria-label={props.colorNames[choice]}
                  checked={props.color === choice}
                  onClick={(event: MouseEvent) => props.onColor(event, choice)}
                  onKeyDown={(event: KeyboardEvent) =>
                    props.onColorKeyDown?.(event)
                  }
                />
              </label>
            ))}
          </div>
          <span role="status">{props.status}</span>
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
