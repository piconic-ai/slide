'use client'

/**
 * What something is for, and the key that does the same, beside it for one who points at
 * it or comes to it with the keys. It is from the BarefootJS registry and drawn as
 * DESIGN.md says: the stylesheet shows it, so it holds no state, and works before any
 * script. It goes into the button that it is about, which has a name of its own for a
 * screen reader. A page without state takes `./server`.
 */
export function Tooltip(props: { words: string; shortcut?: string }) {
  return (
    <span className="tooltip" aria-hidden="true">
      <span>{props.words}</span>
      <kbd hidden={!props.shortcut}>{props.shortcut}</kbd>
    </span>
  )
}
