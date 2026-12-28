'use client'

import { createEffect, createSignal, onCleanup } from '@barefootjs/client'
import type { Lang } from '../src/site/i18n'
import { deleteStickyNote } from '../src/sticky-notes/delete-client'
import type { NoteSaid } from '../src/sticky-notes/note-actions-client'
import { areAway, watchAway } from '../src/sticky-notes/notes-away-client'
import {
  bringIntoView,
  connectNotes,
  showPlace,
} from '../src/sticky-notes/notes-beside-client'
import {
  isInView,
  pageOfNote,
  type InView,
} from '../src/sticky-notes/notes-in-view'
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
  const [isCovered, setCovered] = createSignal(false)
  const [isWriting, setWriting] = createSignal(false)
  const [isAway, setAway] = createSignal(props.canPutAway && areAway())
  const [isOut, setOut] = createSignal(props.first.length > 0 && !isAway())
  const hrefOf = (page: number | null) =>
    props.slide === null || page === null ? null : props.slide + '/' + page
  const wordsOf = (id: string) => {
    const last = said()
    return last?.id === id ? t[last.what] : ''
  }
  let list: HTMLElement | undefined
  let connection: ReturnType<typeof connectNotes> | undefined
  let unwatch: (() => void) | undefined
  let isDrawn = false
  const mount = (element: HTMLElement) => {
    list = element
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
        notes: setNotes,
        view: setView,
        card: setCovered,
        writing: setWriting,
        said: setSaid,
      },
    )
    if (props.canPutAway)
      unwatch = watchAway(({ isAway: next, isAsked }) => {
        setAway(next)
        // Also where the card of the last page lies over the slides.
        if (isAsked) setOut(needed())
      })
  }
  /** Room for the notes, unless they are put away, and for the sheet (F48-AC137). */
  const needed = () => (notes().length > 0 && !isAway()) || isWriting()
  const go = (page: number) => connection?.go(page)
  createEffect(() => {
    const next = needed()
    // The slides stay as they are under a card that one writes on (F48-AC136).
    if (!isCovered()) setOut(next)
  })
  createEffect(() => {
    const out = isOut()
    notes()
    view()
    // Once the notes are drawn.
    queueMicrotask(() => {
      if (!list) return
      showPlace(list, out)
      if (isDrawn) bringIntoView(list, false)
      isDrawn = true
    })
  })
  onCleanup(() => {
    connection?.dispose()
    unwatch?.()
  })
  return (
    <ul
      className="papers"
      aria-label={t.yours}
      hidden={!isOut() || isAway() || notes().length === 0}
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
