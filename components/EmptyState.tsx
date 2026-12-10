import type { Child } from '../types'

export function EmptyState(props: { children?: Child }) {
  const className = 'empty-state'
  return <div className={className}>{props.children}</div>
}
