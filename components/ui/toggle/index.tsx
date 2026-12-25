'use client'

import type { ButtonHTMLAttributes } from '@barefootjs/jsx'
import type { Child } from '../../../types'

interface ToggleProps extends Omit<ButtonHTMLAttributes, 'className'> {
  pressed: boolean
  className?: string
  children?: Child
}

/**
 * A button that stays on until it is pressed again, from the BarefootJS
 * registry and drawn as DESIGN.md says. Whoever uses it holds the state; its
 * name says what pressing it does now.
 */
function Toggle({ pressed, className, children, ...props }: ToggleProps) {
  return (
    <button
      aria-pressed={pressed ? 'true' : 'false'}
      className={className}
      {...props}
    >
      {children}
    </button>
  )
}

export { Toggle }
export type { ToggleProps }
