'use client'

import type { HTMLBaseAttributes } from '@barefootjs/jsx'

interface ProgressProps extends Omit<HTMLBaseAttributes, 'className'> {
  /** How much of `max` is done. */
  value: number
  max?: number
  className?: string
}

/**
 * How far something has come, from the BarefootJS registry and drawn as
 * DESIGN.md says. The registry moves its bar with an inline style, which the
 * pages of the service refuse, so this is the browser's own bar.
 */
function Progress({ value, max, className = '', ...props }: ProgressProps) {
  return (
    <progress
      className={'progress' + (className && ' ' + className)}
      value={value}
      max={max}
      {...props}
    />
  )
}

export { Progress }
export type { ProgressProps }
