import type { Child } from '../types'

export function EmptyNote(props: { children?: Child }) {
  const className = 'empty'
  return <p className={className}>{props.children}</p>
}
