'use client'

import type { ButtonHTMLAttributes } from '@barefootjs/jsx'

interface SwitchProps extends Omit<ButtonHTMLAttributes, 'className'> {
  checked: boolean
  className?: string
}

/**
 * What is on or off and takes effect at once, from the BarefootJS registry and
 * drawn as DESIGN.md says. Whoever uses it holds the state. Of the type
 * `submit` it sends its form, so it works without scripts too; its name comes
 * from a label.
 */
function Switch({ checked, className = '', ...props }: SwitchProps) {
  return (
    <button
      role="switch"
      aria-checked={checked ? 'true' : 'false'}
      className={'switch' + (className && ' ' + className)}
      {...props}
    />
  )
}

export { Switch }
export type { SwitchProps }
