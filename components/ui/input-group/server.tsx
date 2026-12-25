import type { Child } from '../../../types'

interface PageInputGroupProps {
  /** What the typed words go on from, such as the start of an address. */
  prefix: string
  /** The field. */
  children?: Child
}

/**
 * A field whose beginning is given, from the BarefootJS registry and drawn as
 * DESIGN.md says: the two stand in one frame, and only the rest is typed.
 */
export function PageInputGroup(props: PageInputGroupProps) {
  return (
    <div className="prefixed-field">
      <span aria-hidden="true">{props.prefix}</span>
      {props.children}
    </div>
  )
}
