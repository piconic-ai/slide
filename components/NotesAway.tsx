'use client'

import { createSignal, onCleanup } from '@barefootjs/client'
import type { Lang } from '../src/site/i18n'
import {
  areAway,
  putAway,
  watchAway,
} from '../src/sticky-notes/notes-away-client'
import { stickyText } from '../src/sticky-notes/viewer-text'
import { Button } from './ui/button'

/** Puts the notes beside the slides away, or brings them out, in the menu ⋯ (F48-AC122). */
export function NotesAway(props: {
  lang: Lang
  /** Whether there are any as the page comes. */
  hasNotes: boolean
}) {
  const t = stickyText[props.lang]
  const [isAway, setAway] = createSignal(areAway())
  const [hasNotes, setHasNotes] = createSignal(props.hasNotes)
  const counted = (event: Event) =>
    setHasNotes((event as CustomEvent<number>).detail > 0)
  const stops: (() => void)[] = []
  const mount = (element: HTMLElement) => {
    const viewer = element.closest('.viewer')
    viewer?.addEventListener('viewer-notes-changed', counted)
    stops.push(
      () => viewer?.removeEventListener('viewer-notes-changed', counted),
      watchAway((change) => setAway(change.isAway)),
    )
  }
  const press = (event: Event) => {
    putAway(!isAway(), true)
    const menu = (event.currentTarget as Element).closest('details')
    menu?.removeAttribute('open')
    menu?.querySelector('summary')?.focus()
  }
  onCleanup(() => {
    for (const stop of stops) stop()
  })
  return (
    <div className="notes-away" hidden={!hasNotes()} ref={mount}>
      <Button type="button" variant="outline" onClick={press}>
        {isAway() ? t.bringOut : t.putAway}
      </Button>
    </div>
  )
}
