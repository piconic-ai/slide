'use client'

import { createEffect, createSignal, onCleanup } from '@barefootjs/client'
import type { Lang } from '../src/site/i18n'
import { deleteStickyNote } from '../src/sticky-notes/delete-client'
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

/** What is in view and the note that was stuck just now, as the notes are drawn. */
type Drawn = InView & Readonly<{ stuck: string | null }>

const changeFrom = (last: Drawn, now: Drawn) => {
  if (now.stuck !== null && now.stuck !== last.stuck) return 'stuck'
  // The last page has those of pages that are gone, once it is known to be the last.
  const isLast = now.page === now.total && now.total !== last.total
  return isLast || now.page !== last.page ? 'turned' : 'other'
}

/**
 * What a reader noted on the slides, in the order of the pages: on their disc beside the
 * slides (F48-AC112), or under the title, on a tab of their own (F48-AC162).
 */
export function ViewerNotes(props: {
  lang: Lang
  title: string
  /** The share path of the slides; null for slides that turn their own pages. */
  slide: string | null
  /** The page they open on. */
  page: number | null
  first: Note[]
  /** Whether the page has a menu to put them away with (F48-AC157). */
  canPutAway: boolean
  endpoint: string
  externalKey?: string
}) {
  const t = stickyText[props.lang]
  const [notes, setNotes] = createSignal<Note[]>(props.first)
  /** The one that was stuck just now, until anything else changes. */
  const [stuck, setStuck] = createSignal<string | null>(null)
  const [view, setView] = createSignal<InView>({
    page: props.page,
    total: null,
  })
  const [isWriting, setWriting] = createSignal(false)
  const [isAway, setAway] = createSignal(props.canPutAway && areAway())
  const hrefOf = (page: number | null) =>
    props.slide === null || page === null ? null : props.slide + '/' + page
  let list: HTMLElement | undefined
  let connection: ReturnType<typeof connectNotes> | undefined
  let unwatch: (() => void) | undefined
  let drawn: Drawn | undefined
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
        notes: (next) => {
          setStuck(null)
          setNotes(next)
        },
        view: (next) => {
          if (next.page !== view().page) setStuck(null)
          setView(next)
        },
        stuck: setStuck,
        writing: setWriting,
      },
    )
    if (props.canPutAway) unwatch = watchAway(setAway)
  }
  const go = (page: number) => connection?.go(page)
  /** Room for the notes, unless they are put away, and for the sheet (F48-AC137). */
  const isOut = () => (notes().length > 0 && !isAway()) || isWriting()
  createEffect(() => {
    const out = isOut()
    notes()
    const now = { ...view(), stuck: stuck() }
    // Once the notes are drawn.
    queueMicrotask(() => {
      if (!list) return
      showPlace(list, out)
      if (drawn) bringIntoView(list, changeFrom(drawn, now))
      drawn = now
    })
  })
  onCleanup(() => {
    connection?.dispose()
    unwatch?.()
  })
  return (
    <ul
      id="slide-notes"
      className="papers"
      aria-label={t.yours}
      hidden={notes().length === 0}
      data-away={isAway() ? '' : undefined}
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
          isNew={note.id === stuck()}
          page={pageOfNote(note, view().total)}
          href={hrefOf(pageOfNote(note, view().total))}
          onGo={go}
          onAct={(what) => connection?.act(what, note.id)}
        />
      ))}
    </ul>
  )
}
