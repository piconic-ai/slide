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
 * The button of a page that is written on the server and has no state: the
 * same as `components/ui/button`, without its script. A `'use client'` part
 * takes that one. The two need different names: the browser starts a part by
 * its name, and would start this one as the other.
 */
export function PageButton({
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
