'use client'

import { createSignal, onCleanup, onMount } from '@barefootjs/client'
import { followFields } from '../src/decks/fields-client'
import type { SlideColours } from '../src/decks/slide-colours'

interface SlideColoursValueProps {
  /** The colours of the slide when the page was made. */
  chosen: SlideColours
  /** What each pair is called, in the language of the page. */
  names: Readonly<Record<SlideColours, string>>
}

/** The two colours a slide has, and their name; it follows the choice of them. */
export function SlideColoursValue(props: SlideColoursValueProps) {
  const [colours, setColours] = createSignal(props.chosen)
  let root: HTMLElement | undefined
  let stop: (() => void) | undefined
  onMount(() => {
    const item = root?.closest('details')
    if (item)
      stop = followFields(item, (look) =>
        setColours(look.colours ?? props.chosen),
      )
  })
  onCleanup(() => stop?.())
  return (
    <span
      className="slide-state"
      data-colours={colours()}
      ref={(element: HTMLElement) => {
        root = element
      }}
    >
      {props.names[colours()]}
    </span>
  )
}
