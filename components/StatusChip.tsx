'use client'

import type { Child } from '../types'
import type { Publication } from '../src/publication/state'

export function StatusChip(props: {
  state: Publication['kind']
  pendingChip?: boolean
  hidden?: boolean
  children?: Child
}) {
  const className = `status-chip status-${props.state}`
  const pendingChip = props.pendingChip ? 'true' : undefined
  return (
    <span
      className={className}
      data-pending-chip={pendingChip}
      hidden={props.hidden}
    >
      {props.children}
    </span>
  )
}
