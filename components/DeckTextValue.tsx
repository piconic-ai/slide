'use client'

import { createSignal, onCleanup, onMount } from '@barefootjs/client'
import { bindTextItem } from '../src/decks/text-item-client'

interface DeckTextValueProps {
  /** The id of the field this line opens into. */
  field: string
  saved: string
  /** What the line says with nothing written, and with something not saved. */
  none: string
  unsaved: string
}

/**
 * What a line of a slide's page says of the words in its field: what is saved,
 * or that what was typed is not (F03-AC258). It also has the field ready when
 * the line is opened, and closes it when its form is given up.
 */
export function DeckTextValue(props: DeckTextValueProps) {
  const [typed, setTyped] = createSignal(props.saved)
  let root: HTMLElement | undefined
  let unbind: (() => void) | undefined
  onMount(() => {
    const item = root?.closest('details')
    if (item) unbind = bindTextItem(item, props.field, setTyped)
  })
  onCleanup(() => unbind?.())
  return (
    <span
      data-none={typed() === props.saved && !props.saved ? '' : undefined}
      data-unsaved={typed() === props.saved ? undefined : ''}
      ref={(element: HTMLElement) => {
        root = element
      }}
    >
      {typed() === props.saved ? props.saved || props.none : props.unsaved}
    </span>
  )
}
