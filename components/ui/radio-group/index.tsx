'use client'

import type { InputHTMLAttributes } from '@barefootjs/jsx'
import type { Child } from '../../../types'

interface RadioGroupItemProps extends Omit<
  InputHTMLAttributes,
  'className' | 'type'
> {
  /** In place of the row of a mark and words that a form shows. */
  className?: string
  children?: Child
}

/**
 * One of a few choices of which one holds, from the BarefootJS registry and
 * drawn as DESIGN.md says. It is the browser's own mark, so the arrow keys go
 * through the group, a form takes it with it, and it works without scripts. The
 * group is a `fieldset` with a `legend`. A page written on the server takes
 * `components/ui/radio-group/server`.
 */
function RadioGroupItem({
  className = 'choice',
  children,
  ...props
}: RadioGroupItemProps) {
  return (
    <label className={className}>
      <input type="radio" className="radio" {...props} />
      <span>{children}</span>
    </label>
  )
}

export { RadioGroupItem }
export type { RadioGroupItemProps }
