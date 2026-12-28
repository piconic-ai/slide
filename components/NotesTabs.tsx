'use client'

import { createEffect, createSignal, onCleanup } from '@barefootjs/client'
import type { Lang } from '../src/site/i18n'
import {
  connectNotesTab,
  showNotes,
} from '../src/sticky-notes/notes-tab-client'
import { stickyText } from '../src/sticky-notes/viewer-text'
import { TabsList, TabsTrigger } from './ui/tabs'

/**
 * Where the notes have no place beside the slides, two tabs under the title change
 * between the words of the slides and the notes of the reader (F48-AC153). There are
 * none without notes.
 */
export function NotesTabs(props: {
  lang: Lang
  /** Whether there are any as the page comes. */
  hasNotes: boolean
}) {
  const t = stickyText[props.lang]
  const [hasNotes, setHasNotes] = createSignal(props.hasNotes)
  const [isChosen, choose] = createSignal(false)
  let row: HTMLElement | undefined
  let disconnect: (() => void) | undefined
  const mount = (element: HTMLElement) => {
    row = element
    disconnect = connectNotesTab(element, { hasNotes: setHasNotes, choose })
  }
  createEffect(() => {
    const isOut = isChosen() && hasNotes()
    // Once the notes are drawn.
    queueMicrotask(() => row && showNotes(row, isOut))
  })
  onCleanup(() => disconnect?.())
  return (
    <div className="notes-tabs" hidden={!hasNotes()} ref={mount}>
      <TabsList aria-label={t.tabs}>
        <TabsTrigger
          selected={!isChosen()}
          aria-controls="slide-about"
          onClick={() => choose(false)}
        >
          {t.about}
        </TabsTrigger>
        <TabsTrigger
          selected={isChosen()}
          aria-controls="slide-notes"
          onClick={() => choose(true)}
        >
          {t.notes}
        </TabsTrigger>
      </TabsList>
    </div>
  )
}
