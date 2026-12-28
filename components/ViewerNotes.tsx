'use client'

import { createEffect, createSignal, onCleanup } from '@barefootjs/client'
import type { Lang } from '../src/site/i18n'
import { deleteStickyNote } from '../src/sticky-notes/delete-client'
import type { NoteSaid } from '../src/sticky-notes/note-actions-client'
import { areAway, watchAway } from '../src/sticky-notes/notes-away-client'
import {
  connectNotes,
  showPlace,
} from '../src/sticky-notes/notes-beside-client'
import {
  isInView,
  pageOfNote,
  type InView,
} from '../src/sticky-notes/notes-in-view'
import { keepInSight } from '../src/sticky-notes/notes-sight-client'
import { pendingDeletes } from '../src/sticky-notes/undo-store'
import type { ViewerNote as Note } from '../src/sticky-notes/viewer-list'
import { stickyText } from '../src/sticky-notes/viewer-text'
import { ViewerNote } from './ViewerNote'

/**
 * What a reader noted on the slides, in the order of the pages (F48-AC112): on their
 * disc beside the slides, or under the title those of the page in view (F48-AC115).
 */
export function ViewerNotes(props: {
  lang: Lang
  title: string
  /** The share path of the slides; null for slides that turn their own pages. */
  slide: string | null
  /** The page they open on. */
  page: number | null
  first: Note[]
  /** Whether the page has a menu to put them away with (F48-AC122). */
  canPutAway: boolean
  endpoint: string
  externalKey?: string
}) {
  const t = stickyText[props.lang]
  const [notes, setNotes] = createSignal<Note[]>(props.first)
  const [view, setView] = createSignal<InView>({
    page: props.page,
    total: null,
  })
  const [said, setSaid] = createSignal<{ id: string; what: NoteSaid } | null>(
    null,
  )
  const [isWriting, setWriting] = createSignal(false)
  const [isAway, setAway] = createSignal(props.canPutAway && areAway())
  const hrefOf = (page: number | null) =>
    props.slide === null || page === null ? null : props.slide + '/' + page
  const wordsOf = (id: string) => {
    const last = said()
    return last?.id === id ? t[last.what] : ''
  }
  let list: HTMLElement | undefined
  let connection: ReturnType<typeof connectNotes> | undefined
  let sight: ReturnType<typeof keepInSight> | undefined
  let unwatch: (() => void) | undefined
  let isDrawn = false
  /** The page that was in view when the notes were scrolled last. */
  let shown = props.page
  let stuck: string | undefined
  const mount = (element: HTMLElement) => {
    list = element
    sight = keepInSight(element)
    connection = connectNotes(
      element,
      {
        lang: props.lang,
        title: props.title,
        slide: props.slide,
        page: props.page,
        first: props.first,
        endpoint: props.endpoint,
        externalKey: props.externalKey,
      },
      pendingDeletes(deleteStickyNote),
      {
        notes(next, id) {
          stuck = id
          setNotes(next)
        },
        view: setView,
        writing: setWriting,
        said: setSaid,
      },
    )
    if (props.canPutAway) unwatch = watchAway(setAway)
  }
  const go = (page: number) => connection?.go(page)
  /** Room for the notes, unless they are put away, and for the sheet (F48-AC137). */
  const isOut = () => (notes().length > 0 && !isAway()) || isWriting()
  let isDue = false
  const settle = () => {
    isDue = false
    if (!list) return
    showPlace(list, isOut())
    const now = view()
    const isTurned = now.page !== shown
    // They may have turned the page while they wrote on the one before.
    const at = notes().findIndex(
      (note) => note.id === stuck && isInView(note, now),
    )
    shown = now.page
    stuck = undefined
    if (at >= 0) sight?.show(list.children[at] as HTMLElement)
    else if (isDrawn) sight?.settle(isTurned)
    isDrawn = true
  }
  createEffect(() => {
    isOut()
    notes()
    view()
    // Once the notes are drawn, and once for all that changes at a time.
    if (isDue) return
    isDue = true
    queueMicrotask(settle)
  })
  onCleanup(() => {
    sight?.dispose()
    connection?.dispose()
    unwatch?.()
  })
  return (
    <ul
      className="papers"
      aria-label={t.yours}
      hidden={isAway() || notes().length === 0}
      ref={mount}
    >
      {notes().map((note) => (
        <ViewerNote
          key={note.id}
          lang={props.lang}
          id={note.id}
          text={note.note}
          marked={note.marked}
          isHere={isInView(note, view())}
          page={pageOfNote(note, view().total)}
          href={hrefOf(pageOfNote(note, view().total))}
          said={wordsOf(note.id)}
          onGo={go}
          onAct={(what) => connection?.act(what, note.id)}
        />
      ))}
    </ul>
  )
}
