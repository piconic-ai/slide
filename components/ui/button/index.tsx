'use client'

import type { ButtonHTMLAttributes } from '@barefootjs/jsx'
import type { Child } from '../../../types'
import { buttonClass, type ButtonVariant } from '../../../src/site/button-class'

interface ButtonProps extends Omit<ButtonHTMLAttributes, 'className'> {
  /** What pressing it does; black without one. */
  variant?: ButtonVariant
  className?: string
  children?: Child
}

/**
 * The button of a `'use client'` part, from the BarefootJS registry and drawn
 * as DESIGN.md says. A page without state takes `./server`, which brings no
 * script.
 */
function Button({
  variant = 'default',
  className = '',
  children,
  ...props
}: ButtonProps) {
  return (
    <button className={buttonClass(variant, className)} {...props}>
      {children}
    </button>
  )
}

export { Button }
export type { ButtonProps, ButtonVariant }
