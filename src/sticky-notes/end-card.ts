import { isLastPage } from '../share/last-page'
import { checkNewNote, type StickyColor } from './note-rules'

export function cardPhase(
  page: number | null,
  total: number | null,
  dismissed: boolean,
  open: boolean,
) {
  if (dismissed || !isLastPage(page, total)) return 'hide'
  return open ? 'keep' : 'arm'
}

export type Memo = { note: string; color: StickyColor }
export type SavedMemo = Memo & { id: string }
export type CardSave = {
  draft: Memo
  page: number | null
  saved: SavedMemo | null
  deleted: boolean
  busy: boolean
}

export function freshCard(
  page: number | null,
  existing: SavedMemo | null = null,
): CardSave {
  return {
    page,
    draft: { note: existing?.note ?? '', color: existing?.color ?? 'yellow' },
    saved: existing,
    deleted: false,
    busy: false,
  }
}

export function nextSave(state: CardSave) {
  if (state.busy) return { kind: 'wait' } as const
  if (state.deleted) return { kind: 'none' } as const
  const { draft, saved } = state
  // A saved memo left as it is is not checked again: one longer than today's
  // limit stays readable, and its color can still change.
  const unchanged = saved !== null && draft.note === saved.note
  const checked = checkNewNote(
    unchanged ? '' : draft.note,
    draft.color,
    state.page,
  )
  if (!checked.success) return { kind: 'error' } as const
  if (!saved)
    return draft.note
      ? ({ kind: 'create', body: checked.data } as const)
      : ({ kind: 'none' } as const)
  const body = {
    ...(draft.note !== saved.note && { note: draft.note }),
    ...(draft.color !== saved.color && { color: draft.color }),
  }
  return Object.keys(body).length
    ? ({ kind: 'update', id: saved.id, body } as const)
    : ({ kind: 'none' } as const)
}

type SaveEvent =
  | { kind: 'edit'; draft: Memo }
  | { kind: 'flush' }
  | { kind: 'saved'; value: SavedMemo }
  | { kind: 'failed' }
  | { kind: 'gone' }

export function cardSaveEvent(
  state: CardSave,
  event: SaveEvent,
): { state: CardSave; action: ReturnType<typeof nextSave> } {
  const none = { kind: 'none' } as const
  switch (event.kind) {
    case 'edit':
      return {
        state: { ...state, draft: event.draft, deleted: false },
        action: none,
      }
    case 'failed':
      return { state: { ...state, busy: false }, action: none }
    // A 404 leaves the draft visible. Only a new edit may recreate it.
    case 'gone':
      return {
        state: { ...state, busy: false, saved: null, deleted: true },
        action: none,
      }
    case 'saved':
      return cardSaveEvent(
        { ...state, busy: false, saved: event.value },
        { kind: 'flush' },
      )
    case 'flush': {
      const action = nextSave(state)
      return {
        state:
          action.kind === 'create' || action.kind === 'update'
            ? { ...state, busy: true }
            : state,
        action,
      }
    }
  }
}

export function savedNoteId(result: unknown) {
  if (!result || typeof result !== 'object' || !('note' in result)) return null
  const note = result.note
  return note &&
    typeof note === 'object' &&
    'id' in note &&
    typeof note.id === 'string'
    ? note.id
    : null
}
