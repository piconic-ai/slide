import { hintedLogin, toldSession } from '../site/told-session-client'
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

function readDraft(key: string): Draft | null {
  try {
    const draft: Partial<Draft> = JSON.parse(sessionStorage.getItem(key)!)
    return typeof draft.of === 'string' &&
      typeof draft.at === 'number' &&
      draft.at > Number(localStorage.getItem(LEFT)) &&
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
  // Who it is may be as the browser remembers, until the service has said it. To be
  // shown a draft takes the latter.
  let login = hintedLogin()
  let isTold = false
  let written: Written | null = null
  /** One has written on this page. What the tab held before does not count any more. */
  let isBegun = false
  let isOver = false
  function store() {
    try {
      if (!written) return sessionStorage.removeItem(key)
      const draft = { of: login, at: Date.now(), ...written }
      if (login !== null) sessionStorage.setItem(key, JSON.stringify(draft))
    } catch {
      // A tab that keeps nothing: it is gone with the page.
    }
  }
  void toldSession().then((session) => {
    if (isOver || !session?.signedIn) return
    isTold = true
    login = session.login
    if (isBegun) return store()
    const draft = readDraft(key)
    if (draft?.of === login) resume(draft.sheet, draft.text)
  })
  return {
    /** Null: nothing is being written, or no more. */
    write(next: Written | null) {
      written = next
      isBegun ||= next !== null
      // The sheet came out by itself, and there may be a draft for it.
      if (isBegun || isTold) store()
    },
    dispose() {
      isOver = true
    },
  }
}

/** The drafts of all but one reader go as that one signs in, and all as one signs out. */
export function forgetDrafts(except?: string) {
  try {
    if (!except) localStorage.setItem(LEFT, `${Date.now()}`)
    for (const key of Object.keys(sessionStorage))
      if (key.startsWith(DRAFT) && !(except && readDraft(key)?.of === except))
        sessionStorage.removeItem(key)
  } catch {}
}
