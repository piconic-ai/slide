import { NOTE_MAX_CODE_POINTS, noteLength } from './note-rules'
import type { ViewerNote } from './viewer-list'

/** What the sheet is out for: a new note on a page, or one that is there already. */
export type OpenSheet =
  | Readonly<{ kind: 'new'; page: number | null }>
  | Readonly<{ kind: 'edit'; page: number | null; id: string; was: string }>
export type Sheet = Readonly<{ kind: 'away' }> | OpenSheet

export type SheetError = 'error' | 'changeError' | 'forbidden' | 'gone'
export type SheetResult =
  | Readonly<{ kind: 'saved'; note: ViewerNote }>
  | Readonly<{ kind: 'login' | 'forbidden' | 'gone' | 'failed' }>

const AWAY: Sheet = { kind: 'away' }
/** How long a note that was given up can be had back (F48-AC110). */
const OFFER_MS = 5000

/** Whether a memo can be kept: it says something, and no more than fits (F48-AC103). */
export function canKeep(text: string) {
  const length = noteLength(text.trim())
  return length > 0 && length <= NOTE_MAX_CODE_POINTS
}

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
  login(): void
  schedule(run: () => void, delay: number): Timer
  cancel(timer: Timer | undefined): void
}) {
  let sheet: Sheet = AWAY
  let isSaving = false
  let given: { sheet: OpenSheet; text: string } | null = null
  let offer: Timer | undefined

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

  function close() {
    if (sheet.kind === 'away' || isSaving) return
    const left = sheet
    const text = deps.memo.get()
    putAway()
    if (left.kind === 'edit' || !text.trim()) return
    withdraw()
    given = { sheet: left, text }
    deps.showOffer(true)
    offer = deps.schedule(withdraw, OFFER_MS)
  }

  function answered(open: OpenSheet, result: SheetResult) {
    switch (result.kind) {
      case 'saved':
        putAway()
        return deps.saved(result.note)
      case 'login':
        return deps.login()
      case 'failed':
        return deps.showError(open.kind === 'new' ? 'error' : 'changeError')
      default:
        return deps.showError(result.kind)
    }
  }
  async function submit(open: OpenSheet) {
    const text = deps.memo.get().trim()
    if (isSaving || !canKeep(text)) return
    if (open.kind === 'edit' && text === open.was.trim()) return putAway()
    isSaving = true
    deps.showSaving(true)
    deps.showError(null)
    const result = await deps.save(open, text)
    isSaving = false
    deps.showSaving(false)
    answered(open, result)
  }

  return {
    /** The button was pressed, or Enter on the sheet. */
    press() {
      if (sheet.kind !== 'away') return submit(sheet)
      const page = deps.page()
      if (!deps.isTaken(page)) take({ kind: 'new', page }, '')
    },
    edit({ id, page, note }: Pick<ViewerNote, 'id' | 'page' | 'note'>) {
      close()
      if (sheet.kind === 'away')
        take({ kind: 'edit', id, page, was: note }, note)
    },
    close,
    undo() {
      // While the sheet is being kept, what is on it stays.
      if (!given || isSaving) return
      const { sheet: left, text } = given
      withdraw()
      // What is on the sheet now goes the same way.
      close()
      take(left, text)
    },
    dispose: () => deps.cancel(offer),
  }
}
