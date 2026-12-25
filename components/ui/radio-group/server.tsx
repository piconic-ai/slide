import type { InputHTMLAttributes } from '@barefootjs/jsx'
import type { Child } from '../../../types'

/**
 * A few choices of which one holds, on a page that is written on the server,
 * from the BarefootJS registry and drawn as DESIGN.md says.
 */
export function PageRadioGroup(props: { legend: string; children?: Child }) {
  return (
    <fieldset className="choices">
      <legend>{props.legend}</legend>
      {props.children}
    </fieldset>
  )
}

interface PageRadioGroupItemProps extends Omit<
  InputHTMLAttributes,
  'className' | 'type'
> {
  children?: Child
}

/** One of the choices: a mark, and its words beside it. */
export function PageRadioGroupItem({
  children,
  ...props
}: PageRadioGroupItemProps) {
  return (
    <label className="choice">
      <input type="radio" className="radio" {...props} />
      <span>{children}</span>
    </label>
  )
}
