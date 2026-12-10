import type { Child } from '../types'
export function PrefixedField(props: { prefix: string; children?: Child }) {
  return (
    <div className="prefixed-field">
      <span aria-hidden="true">{props.prefix}</span>
      {props.children}
    </div>
  )
}
