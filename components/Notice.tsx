'use client'

import type { Child } from '../types'

export function Notice(props: {
  tone: 'success' | 'warning' | 'danger'
  role?: 'alert' | 'status' | 'note'
  id?: string
  fieldError?: boolean
  hidden?: boolean
  children?: Child
}) {
  const className =
    'notice-' + props.tone + (props.fieldError ? ' field-error' : '')
  return (
    <p
      className={className}
      id={props.id}
      role={props.role}
      hidden={props.hidden}
    >
      {props.children}
    </p>
  )
}
