import { NOTE_MAX_CODE_POINTS, noteLength } from './note-rules'
import type { ViewerNote } from './viewer-list'

/** What the sheet is out for: a new note on a page, or one that is there already. */
export type OpenSheet =
  | Readonly<{ kind: 'new'; page: number | null }>
  | Readonly<{ kind: 'edit'; page: number | null; id: string; was: string }>
export type Sheet = Readonly<{ kind: 'away' }> | OpenSheet

export type SheetError =
  | 'error'
  | 'changeError'
  | 'forbidden'
  | 'changeForbidden'
  | 'gone'
  | 'there'
  | 'tooLong'
/** What the card of the last page could not keep, and why (F48-AC141). */
export type LeftMemo = Readonly<{
  sheet: OpenSheet
  text: string
  why: SheetError
}>
export type SheetResult =
  | Readonly<{ kind: 'saved'; note: ViewerNote }>
  /** Nothing was kept: another memo is there, which this one would replace. */
  | Readonly<{ kind: 'there'; note: ViewerNote }>
  | Readonly<{ kind: 'login' | 'forbidden' | 'gone' | 'failed' }>

const AWAY: Sheet = { kind: 'away' }
const REFUSED = {
  new: { failed: 'error', forbidden: 'forbidden' },
  edit: { failed: 'changeError', forbidden: 'changeForbidden' },
} as const
/** The card says the same of a note that it was to make and of one that is there. */
const OF_NEW: Partial<Record<SheetError, SheetError>> = {
  changeError: 'error',
  changeForbidden: 'forbidden',
}
/** How long a note that was given up can be had back (F48-AC110). */
const OFFER_MS = 5000

/** Whether a memo can be kept: it says something, and no more than fits (F48-AC103). */
export function canKeep(text: string) {
  const length = noteLength(text.trim())
  return length > 0 && length <= NOTE_MAX_CODE_POINTS
}

/** Whether anything was written on the sheet, or changed. */
export const isTouched = (sheet: OpenSheet, text: string) =>
  text.trim() !== (sheet.kind === 'edit' ? sheet.was.trim() : '')

/**
 * The sheet that a note is written on (F48-AC107 to F48-AC110, F48-AC117). One button
 * brings it out and then sticks what is written on it.
 */
export function createNoteSheet<Timer>(deps: {
  show(sheet: Sheet): void
  showSaving(isSaving: boolean): void
  showError(error: SheetError | null): void
  /** Whether what was given up can be had back now. */
  showOffer(isOffered: boolean): void
  memo: { get(): string; set(text: string): void; focus(): void }
  focusButton(): void
  /** The page in view; null where it is not known. */
  page(): number | null
  /** Whether another part of the page is where one writes now. */
  isTaken(page: number | null): boolean
  save(sheet: OpenSheet, text: string): Promise<SheetResult>
  saved(note: ViewerNote): void
  /** The service has a memo that nobody knew of here. */
  found(note: ViewerNote): void
  /** The service does not know the note any more. */
  gone(id: string): void
  login(): void
  schedule(run: () => void, delay: number): Timer
  cancel(timer: Timer | undefined): void
}) {
  let sheet: Sheet = AWAY
  let isSaving = false
  /** Its reader is gone: what the service answers from then on is for nobody. */
  let isCleared = false
  let given: { sheet: OpenSheet; text: string } | null = null
  let offer: Timer | undefined
  /** What the card could not keep, while the sheet is still being kept itself. */
  let waiting: LeftMemo | null = null

  function show(next: Sheet) {
    sheet = next
    deps.show(next)
  }
  function withdraw() {
    deps.cancel(offer)
    given = null
    deps.showOffer(false)
  }
  function take(next: OpenSheet, text: string) {
    deps.showError(null)
    show(next)
    deps.memo.set(text)
    // At once: a phone brings its keyboard only for the press itself.
    deps.memo.focus()
  }
  function putAway() {
    show(AWAY)
    deps.focusButton()
  }

  /** Keeps what is on the sheet for a moment, if anything was written or changed. */
  function offerBack() {
    const text = deps.memo.get()
    if (sheet.kind === 'away' || !isTouched(sheet, text)) return
    withdraw()
    given = { sheet, text }
    deps.showOffer(true)
    offer = deps.schedule(withdraw, OFFER_MS)
  }
  /** What could not be kept elsewhere on the page goes on here (F48-AC141). */
  function takeOver(memo: LeftMemo) {
    if (isSaving) {
      waiting = memo
      return
    }
    const { sheet: left, text, why } = memo
    offerBack()
    take(left, text)
    deps.showError(left.kind === 'new' ? (OF_NEW[why] ?? why) : why)
  }
  function close() {
    if (sheet.kind === 'away' || isSaving) return
    offerBack()
    putAway()
  }

  function answered(open: OpenSheet, result: SheetResult) {
    switch (result.kind) {
      case 'saved':
        putAway()
        // What was given up of the same note is older than this.
        if (given?.sheet.kind === 'edit' && given.sheet.id === result.note.id)
          withdraw()
        return deps.saved(result.note)
      case 'there': {
        deps.found(result.note)
        // Both are on the sheet now, for its reader to see before they are kept.
        const { id, page, note } = result.note
        const both = `${note}\n${deps.memo.get().trim()}`
        take({ kind: 'edit', id, page, was: note }, both)
        return deps.showError('there')
      }
      case 'login':
        return deps.login()
      case 'gone':
        // What was written can still be stuck, as a new one.
        if (open.kind === 'edit') deps.gone(open.id)
        show({ kind: 'new', page: open.page })
        return deps.showError('gone')
      default:
        return deps.showError(REFUSED[open.kind][result.kind])
    }
  }
  async function submit(open: OpenSheet) {
    const text = deps.memo.get().trim()
    if (isSaving || !canKeep(text)) return
    if (open.kind === 'edit' && text === open.was.trim()) return putAway()
    isSaving = true
    deps.showSaving(true)
    deps.showError(null)
    isCleared = false
    const result = await deps.save(open, text)
    isSaving = false
    deps.showSaving(false)
    if (isCleared) return
    answered(open, result)
    // One who has to sign in leaves with what is on the sheet.
    if (waiting && result.kind !== 'login') takeOver(waiting)
    waiting = null
  }

  return {
    /** The button was pressed, or Enter on the sheet. */
    press() {
      if (sheet.kind !== 'away') return submit(sheet)
      const page = deps.page()
      if (!deps.isTaken(page)) take({ kind: 'new', page }, '')
    },
    edit({ id, page, note }: Pick<ViewerNote, 'id' | 'page' | 'note'>) {
      if (isSaving) return
      // That one is on the sheet already, with what was changed of it.
      if (sheet.kind === 'edit' && sheet.id === id) return deps.memo.focus()
      offerBack()
      take({ kind: 'edit', id, page, was: note }, note)
    },
    close,
    /** What the page was left with is on the sheet again, unless one has begun anew. */
    resume(left: OpenSheet, text: string) {
      if (sheet.kind === 'away' || !isTouched(sheet, deps.memo.get()))
        take(left, text)
    },
    takeOver,
    /** The reader is gone, and all that they had written here goes with them. */
    clear() {
      isCleared = true
      waiting = null
      withdraw()
      if (sheet.kind !== 'away') show(AWAY)
      deps.memo.set('')
    },
    undo() {
      // While the sheet is being kept, what is on it stays.
      if (!given || isSaving) return
      const { sheet: left, text } = given
      withdraw()
      // What is on the sheet now goes the same way.
      offerBack()
      take(left, text)
    },
    /** The slides tell their page only now: it is where the sheet came out. */
    place(page: number | null) {
      if (sheet.kind !== 'new' || sheet.page !== null || page === null) return
      // One writes on a note that is there, if nothing was written yet.
      const isEmpty = !deps.memo.get().trim()
      if (!isEmpty || !deps.isTaken(page)) show({ ...sheet, page })
    },
    /** With a note that is deleted goes what was being changed of it. */
    drop(isRemoved: (id: string) => boolean) {
      const isGone = (of: Sheet) => of.kind === 'edit' && isRemoved(of.id)
      if (given && isGone(given.sheet)) withdraw()
      if (!isSaving && isGone(sheet)) putAway()
    },
    dispose: () => deps.cancel(offer),
  }
}
