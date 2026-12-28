import { routeOf } from '@/zero/shared'
import type { OpenSheet, SheetResult } from './note-sheet-controller'
import type { NoteAsked } from './notes-beside-client'
import type { pendingDeletes } from './undo-store'
import { readViewerNotes, type ViewerNote } from './viewer-list'

/**
 * Whether the reader is back from signing in to write a note here (F48-AC123). The mark
 * goes from the address, so that it is for once.
 */
export function comesBackToWrite(isExternal: boolean) {
  const url = new URL(location.href)
  const isAsked = isExternal
    ? url.hash === '#sticky=new'
    : url.searchParams.get('sticky') === 'new'
  if (!isAsked) return false
  if (isExternal) url.hash = ''
  else url.searchParams.delete('sticky')
  history.replaceState(history.state, '', url)
  return true
}

/** How long the service has to answer before one may try again. */
const PATIENCE_MS = 15_000

type Target = Readonly<{ endpoint: string; externalKey?: string | undefined }>
type Viewer = EventTarget | null | undefined

/** Asks the notes beside the slides, which know them all. */
function ask(viewer: Viewer, detail: NoteAsked) {
  viewer?.dispatchEvent(new CustomEvent('sticky-note-ask', { detail }))
  return detail.note
}

/** The note that a page has already, while it holds no more than one (#1670). */
export const noteThere = (viewer: Viewer, page: number | null) =>
  ask(viewer, { page })

/** A note as it is by now, if it is still there. */
export const noteNow = (viewer: Viewer, id: string) => ask(viewer, { id })

/** What the notes beside the slides are told of one of them, or of one more. */
export type NoteTold = Readonly<{
  note: ViewerNote
  /** It was kept here just now, and is not one that turned out to be there. */
  isKept: boolean
}>
export const tellNote = (viewer: Viewer, note: ViewerNote, isKept: boolean) =>
  viewer?.dispatchEvent(
    new CustomEvent<NoteTold>('sticky-note-saved', {
      detail: { note, isKept },
    }),
  )

/** Tells the notes beside the slides that the service does not know one any more. */
export const tellGone = (viewer: Viewer, id: string) =>
  viewer?.dispatchEvent(new CustomEvent('sticky-note-gone', { detail: { id } }))

/**
 * What was sent and got no answer, by the note that it was for or by the sheet that is
 * to become one. The service may have kept it all the same.
 */
const unanswered = new Map<string | OpenSheet, Set<string>>()

/** Keeps what was written, unless the service has a memo that nobody saw here. */
export async function keepNote(
  target: Target,
  deletes: Pick<
    ReturnType<typeof pendingDeletes>,
    'pendingOnPage' | 'commitNow'
  >,
  sheet: OpenSheet,
  text: string,
): Promise<SheetResult> {
  // What is being deleted on the page is there until it is gone.
  const going = sheet.kind === 'new' && deletes.pendingOnPage(sheet.page)
  if (going) await deletes.commitNow(going.id)
  const draft = sheet.kind === 'edit' ? sheet.id : sheet
  const sent = unanswered.get(draft) ?? new Set()
  let result = await saveSheet(target, sheet, text)
  if (result.kind === 'there' && sent.has(result.note.note)) {
    // That one is from here, and only the answer to it was lost.
    const { id, page, note } = result.note
    result = await saveSheet(
      target,
      { kind: 'edit', id, page, was: note },
      text,
    )
  }
  if (result.kind === 'failed') unanswered.set(draft, sent.add(text))
  if (result.kind === 'saved') unanswered.delete(draft)
  return result
}

/** Deletes the note of a memo that was emptied, if it says nothing else by now. */
export const dropNote = ({ id, note }: Pick<ViewerNote, 'id' | 'note'>) =>
  send(
    'DELETE',
    routeOf('DELETE /api/sticky-notes/:id', { params: { id } }),
    { was: note },
    false,
  )

/** Keeps what the sheet says: a new note, or another memo for one that is there. */
export function saveSheet(
  { endpoint, externalKey }: Target,
  sheet: OpenSheet,
  note: string,
) {
  const isExternal = externalKey !== undefined
  if (sheet.kind === 'edit') {
    const url = routeOf('PATCH /api/sticky-notes/:id', {
      params: { id: sheet.id },
    })
    return send('PATCH', url, { note, was: sheet.was }, isExternal)
  }
  const body = isExternal
    ? { note, key: externalKey }
    : { note, page: sheet.page }
  return send('POST', endpoint, body, isExternal)
}

async function send(
  method: 'POST' | 'PATCH' | 'DELETE',
  url: string,
  body: object,
  isExternal: boolean,
): Promise<SheetResult> {
  try {
    const response = await fetch(url, {
      method,
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      // One may leave the page as soon as it is written.
      keepalive: true,
      signal: AbortSignal.timeout(PATIENCE_MS),
    })
    const { status, ok } = response
    if (status === 401) return { kind: 'login' }
    if (status === 403) return { kind: 'forbidden' }
    // It is not there any more, whether that was asked for or not.
    if (status === 204 || (status === 404 && method !== 'POST'))
      return { kind: 'gone' }
    if (ok || status === 409) {
      const kept: { note?: unknown } = await response.json()
      const [there] = readViewerNotes({ notes: [kept.note] }, isExternal)
      if (there) return { kind: ok ? 'saved' : 'there', note: there }
    }
  } catch {
    // What was written stays on the sheet, to be sent again.
  }
  return { kind: 'failed' }
}

/** Where a press on Enter ends a line and does not send it: a finger writes there. */
export const writesByFinger = () => matchMedia('(pointer: coarse)').matches

type Key = Pick<KeyboardEvent, 'key' | 'shiftKey' | 'isComposing' | 'keyCode'>
/** Whether a key is for the conversion of what is typed. Safari ends one before it
 * tells of the key that did so. */
const converts = (event: Key) => event.isComposing || event.keyCode === 229

/** Whether a key sends what is written (F48-AC108). */
export const sends = (event: Key) =>
  event.key === 'Enter' &&
  !event.shiftKey &&
  !converts(event) &&
  !writesByFinger()

/** Whether Escape is for the sheet, and not for what lies over the page. */
export const givesUp = (event: Key) =>
  event.key === 'Escape' &&
  !converts(event) &&
  !document.querySelector(':popover-open, dialog[open], [data-menu][open]')

/**
 * Tells the page that one writes on the sheet, or no more: the slides make room for
 * it, and the card of the last page waits.
 */
export function tellWriting(place: HTMLElement, isWriting: boolean) {
  place.closest('.slide-page')?.toggleAttribute('data-writing', isWriting)
  place.closest('.viewer')?.dispatchEvent(new Event('viewer-writing-changed'))
}

/** How long a browser may go on moving the page once the keyboard is there. */
const MOVING_MS = 1000
/** After so long without a move the page stands still. */
const STILL_MS = 120
const KEYS = 'keys-cover'

/**
 * How much of the window a keyboard is about to cover: what it did last in one of this
 * height, or else as much as they do more or less on a phone and on a tablet.
 */
function expectedKeys() {
  // It comes only where a finger brought the sheet out, and not after signing in.
  if (!writesByFinger() || navigator.userActivation?.isActive === false)
    return 0
  try {
    const kept = sessionStorage.getItem(`${KEYS}:${innerHeight}`)
    if (kept) return Number(kept)
  } catch {}
  return Math.min(400, Math.round(innerHeight * 0.48))
}
function rememberKeys(covered: number) {
  try {
    if (covered > 0)
      sessionStorage.setItem(`${KEYS}:${innerHeight}`, `${covered}`)
  } catch {}
}

/**
 * While one writes, tells the stylesheet how much of the window the keyboard covers,
 * since a browser leaves behind it what is fixed to the lower edge, and stands the
 * slides at the upper edge of what is seen of the page (F48-AC107).
 *
 * It begins before there is a keyboard, with what one is likely to cover: Safari moves
 * the page away for a field that would be behind it.
 */
export function makeRoomForKeys(place: HTMLElement) {
  const view = window.visualViewport
  const page = place.closest<HTMLElement>('.slide-page')
  const floor = place.querySelector('.note-floor')
  const slides = page?.querySelector('.stage')
  let movesUntil = 0
  let still: number | undefined
  const cover = (height: number) =>
    page?.style.setProperty('--covered', `${height}px`)
  /** Where what is seen begins. `offsetTop` counts from elsewhere in Safari. */
  const top = () => (view ? view.pageTop - window.scrollY : 0)
  const measure = () => {
    if (!view || !floor) return 0
    const edge = floor.getBoundingClientRect().bottom
    const covered = Math.max(0, Math.round(edge - top() - view.height))
    cover(covered)
    return covered
  }
  const stand = (covered: number) => {
    const at = slides?.getBoundingClientRect()
    // On a wide screen they stand beside the sheet, and there is room for both but
    // for a keyboard.
    if (at && (at.left <= 0 || covered > 0))
      window.scrollBy({ top: at.top - top() })
  }
  // While the keyboard comes, Safari moves the page and takes it back, and what it
  // tells of it does not fit together.
  const settleOnceStill = (after = STILL_MS) => {
    window.clearTimeout(still)
    still = window.setTimeout(() => {
      const covered = measure()
      rememberKeys(covered)
      stand(covered)
    }, after)
  }
  const resized = () => {
    movesUntil = performance.now() + MOVING_MS
    settleOnceStill()
  }
  // Later on it is the reader who moves the page.
  const moved = () => {
    if (performance.now() < movesUntil) settleOnceStill()
    else if (movesUntil) measure()
  }
  const expected = view && floor ? expectedKeys() : 0
  if (expected) cover(expected)
  stand(expected)
  // None comes where another keyboard is at hand.
  settleOnceStill(MOVING_MS)
  view?.addEventListener('resize', resized)
  view?.addEventListener('scroll', moved)
  return () => {
    window.clearTimeout(still)
    view?.removeEventListener('resize', resized)
    view?.removeEventListener('scroll', moved)
    page?.style.removeProperty('--covered')
  }
}
