import { toldSession } from '../site/told-session-client'
import type { OpenSheet } from './note-sheet-controller'

/**
 * What was written on the sheet and is not kept yet, for the tab, by the slides it is
 * for. It is of one reader, and nobody else is shown it (F48-AC111).
 */
const DRAFT = 'note-draft:'
type Written = Readonly<{ sheet: OpenSheet; text: string }>
type Draft = Written & Readonly<{ of: string }>

const isPage = (page: unknown) => page === null || typeof page === 'number'
function isSheet(value: Partial<OpenSheet> | undefined): value is OpenSheet {
  if (value?.kind === 'new') return isPage(value.page)
  return (
    value?.kind === 'edit' &&
    isPage(value.page) &&
    typeof value.id === 'string' &&
    typeof value.was === 'string'
  )
}

function readDraft(key: string): Draft | null {
  try {
    const draft: Partial<Draft> = JSON.parse(sessionStorage.getItem(key)!)
    return typeof draft.of === 'string' &&
      typeof draft.text === 'string' &&
      isSheet(draft.sheet)
      ? (draft as Draft)
      : null
  } catch {
    return null
  }
}

/** Keeps the draft for some slides, and has back what the tab holds of its reader. */
export function connectDraft(
  slides: string,
  resume: (sheet: OpenSheet, text: string) => void,
) {
  const key = DRAFT + slides
  let login: string | null = null
  let written: Written | null = null
  let isOver = false
  function store() {
    // Until it is told whose it is, it is for the page alone.
    if (login === null) return
    try {
      if (written)
        sessionStorage.setItem(key, JSON.stringify({ of: login, ...written }))
      else sessionStorage.removeItem(key)
    } catch {
      // A tab that keeps nothing: it is gone with the page.
    }
  }
  void toldSession().then((session) => {
    if (isOver || !session?.signedIn) return
    login = session.login
    // What one has begun by now is what counts.
    if (written) return store()
    const draft = readDraft(key)
    if (draft?.of === login) resume(draft.sheet, draft.text)
  })
  return {
    /** Null: nothing is being written, or no more. */
    write(next: Written | null) {
      written = next
      store()
    },
    dispose() {
      isOver = true
    },
  }
}

/** The drafts of all but one reader go as that one signs in, and all as one signs out. */
export function forgetDrafts(except?: string) {
  try {
    for (const key of Object.keys(sessionStorage))
      if (key.startsWith(DRAFT) && !(except && readDraft(key)?.of === except))
        sessionStorage.removeItem(key)
  } catch {}
}
