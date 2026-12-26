import type { SlideColours } from '../src/decks/slide-colours'

/**
 * Whether readers can open a slide, in words beside its mark: its two colours
 * while they can, and grey while its author alone sees it (F52-AC7).
 */
export function SlideState(props: {
  colours: SlideColours | null
  label: string
}) {
  return (
    <span className="slide-state" data-colours={props.colours ?? undefined}>
      {props.label}
    </span>
  )
}
