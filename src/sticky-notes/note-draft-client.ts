import { HINT, hintedLogin, toldSession } from '../site/told-session-client'
import { isStickyPage } from './note-rules'
import type { OpenSheet } from './note-sheet-controller'

/**
 * What was written on the sheet and is not kept yet, for the tab, by the slides it is
 * for. It is of one reader, and nobody else is shown it (F48-AC111).
 */
const DRAFT = 'note-draft:'
/** When somebody signed out in this browser last. Other tabs have drafts of before. */
const LEFT = 'slide:left'
type Written = Readonly<{ sheet: OpenSheet; text: string }>
type Draft = Written & Readonly<{ of: string; at: number }>

const isPage = (page: unknown) => page === null || isStickyPage(page)
function isSheet(value: Partial<OpenSheet> | undefined): value is OpenSheet {
  if (value?.kind === 'new') return isPage(value.page)
  return (
    value?.kind === 'edit' &&
    isPage(value.page) &&
    typeof value.id === 'string' &&
    typeof value.was === 'string'
  )
}

function leftAt() {
  try {
    return Number(localStorage.getItem(LEFT))
  } catch {
    return 0
  }
}

function readDraft(key: string): Draft | null {
  try {
    const draft: Partial<Draft> = JSON.parse(sessionStorage.getItem(key)!)
    return typeof draft.of === 'string' &&
      typeof draft.at === 'number' &&
      draft.at > leftAt() &&
      typeof draft.text === 'string' &&
      isSheet(draft.sheet)
      ? (draft as Draft)
      : null
  } catch {
    return null
  }
}

/**
 * Keeps the draft for some slides, and has back what the tab holds of the reader that
 * the page was made for. Once that one has left, the page keeps nothing more of them.
 */
export function connectDraft(
  slides: string,
  reader: string,
  show: {
    resume(sheet: OpenSheet, text: string): void
    /** The reader signed out, or somebody else is there: nothing of theirs stays. */
    clear(): void
  },
) {
  const key = DRAFT + slides
  const since = Date.now()
  /** The service has said that the reader is there. Nobody else is shown a draft. */
  let isTold = false
  let written: Written | null = null
  /** One has written on this page. What the tab held before does not count any more. */
  let isBegun = false
  let isOver = false
  function store() {
    try {
      if (!written) return sessionStorage.removeItem(key)
      const draft: Draft = { of: reader, at: Date.now(), ...written }
      sessionStorage.setItem(key, JSON.stringify(draft))
    } catch {
      // A tab that keeps nothing: it is gone with the page.
    }
  }
  function resume() {
    if (isOver || !isTold || isBegun) return
    const draft = readDraft(key)
    if (draft?.of === reader) show.resume(draft.sheet, draft.text)
  }
  /** The reader has left. Those of who is there now stay in the tab. */
  function leave(next?: string) {
    if (isOver) return
    isOver = true
    clearTab(({ of }) => next === undefined || of === next)
    show.clear()
  }
  // In another tab they sign out, or somebody else signs in.
  const elsewhere = ({ key: changed }: StorageEvent) => {
    const now = hintedLogin()
    if (changed === LEFT) leave()
    else if (changed === HINT && now !== null && now !== reader) leave(now)
  }
  // Nothing of that is heard by a page that the browser keeps for the way back.
  const back = ({ persisted }: PageTransitionEvent) => {
    if (persisted && leftAt() > since) leave()
  }
  window.addEventListener('storage', elsewhere)
  window.addEventListener('pageshow', back)
  void toldSession().then((session) => {
    if (isOver || !session?.signedIn) return
    if (session.login !== reader) return leave(session.login)
    isTold = true
    resume()
  })
  return {
    /** Null: nothing is being written, or no more. */
    write(next: Written | null) {
      if (isOver) return
      written = next
      isBegun ||= next !== null
      // The sheet came out by itself, and there may be a draft for it.
      if (isBegun || isTold) store()
    },
    /** Asks once more for what the tab holds, where it could not be shown. */
    resume,
    dispose() {
      isOver = true
      window.removeEventListener('storage', elsewhere)
      window.removeEventListener('pageshow', back)
    },
  }
}

/** Takes the drafts from this tab that are from before somebody left, and more. */
function clearTab(stays: (draft: Draft) => boolean) {
  try {
    for (const key of Object.keys(sessionStorage)) {
      const draft = key.startsWith(DRAFT) ? readDraft(key) : undefined
      if (draft === null || (draft && !stays(draft)))
        sessionStorage.removeItem(key)
    }
  } catch {}
}

/** The drafts of all but one reader go as that one signs in, and all as one signs out. */
export function forgetDrafts(except?: string) {
  try {
    if (!except) localStorage.setItem(LEFT, `${Date.now()}`)
  } catch {}
  clearTab(({ of }) => of === except)
}
