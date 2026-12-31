'use client'

import type { InputHTMLAttributes } from '@barefootjs/jsx'
import { fieldClass } from '../../../src/site/field'

interface InputProps extends Omit<InputHTMLAttributes, 'className'> {
  className?: string
  /** The two that BarefootJS's types leave out. */
  autocapitalize?: 'none'
  inputmode?: 'url'
}

/**
 * The one-line field of a `'use client'` part, from the BarefootJS registry
 * and drawn as DESIGN.md says. A page without state takes `./server`, which
 * brings no script.
 */
function Input({ className = '', spellcheck, ...props }: InputProps) {
  // Among the rest, a `spellcheck` of false would lose its attribute in the
  // browser, and that means "as you like".
  return (
    <input
      className={fieldClass(className)}
      spellcheck={spellcheck}
      {...props}
    />
  )
}

export { Input }
export type { InputProps }
