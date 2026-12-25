'use client'

import type { InputHTMLAttributes } from '@barefootjs/jsx'

interface CheckboxProps extends Omit<
  InputHTMLAttributes,
  'className' | 'type'
> {
  className?: string
}

/**
 * What is agreed to or chosen before a form is sent, from the BarefootJS
 * registry and drawn as DESIGN.md says. It is the browser's own box, so a form
 * takes it with it and it works without scripts. Put it first in a
 * `label.choice`, before its words.
 */
function Checkbox({ className = '', ...props }: CheckboxProps) {
  return (
    <input
      type="checkbox"
      className={'checkbox' + (className && ' ' + className)}
      {...props}
    />
  )
}

export { Checkbox }
export type { CheckboxProps }
