'use client'

import { createSignal, onCleanup, onMount } from '@barefootjs/client'
import { bindTextItem } from '../src/decks/text-item-client'

interface DeckTextValueProps {
  /** The ids of the fields this line opens into. */
  fields: readonly string[]
  saved: string
  /** What the line says with nothing written, and with something not saved. */
  none: string
  unsaved: string
}

/**
 * What a line of a page says of the words in its fields: what is saved, or that
 * what was typed is not (F03-AC258, F28-AC129). It also has the first field ready
 * when the line is opened, and closes it when its form is given up.
 */
export function DeckTextValue(props: DeckTextValueProps) {
  const [isSaved, setIsSaved] = createSignal(true)
  let root: HTMLElement | undefined
  let unbind: (() => void) | undefined
  onMount(() => {
    const item = root?.closest('details')
    if (item) unbind = bindTextItem(item, props.fields, setIsSaved)
  })
  onCleanup(() => unbind?.())
  return (
    <span
      data-none={isSaved() && !props.saved ? '' : undefined}
      data-unsaved={isSaved() ? undefined : ''}
      ref={(element: HTMLElement) => {
        root = element
      }}
    >
      {isSaved() ? props.saved || props.none : props.unsaved}
    </span>
  )
}
