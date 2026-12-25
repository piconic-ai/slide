import type { SelectHTMLAttributes } from '@barefootjs/jsx'
import type { Child } from '../../../types'
import { fieldClass } from '../../../src/site/field-class'

interface PageNativeSelectProps extends Omit<
  SelectHTMLAttributes,
  'className'
> {
  className?: string
  children?: Child
}

/**
 * The browser's own choice from a list on a page that is written on the
 * server, from the BarefootJS registry and drawn as DESIGN.md says.
 */
export function PageNativeSelect({
  className = '',
  children,
  ...props
}: PageNativeSelectProps) {
  return (
    <select className={fieldClass(className)} {...props}>
      {children}
    </select>
  )
}
