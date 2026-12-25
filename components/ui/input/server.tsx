import type { InputHTMLAttributes } from '@barefootjs/jsx'
import { fieldClass } from '../../../src/site/field-class'

interface PageInputProps extends Omit<InputHTMLAttributes, 'className'> {
  className?: string
  /** The two that BarefootJS's types leave out. */
  autocapitalize?: 'none'
  inputmode?: 'numeric' | 'url'
}

/**
 * The one-line field of a page that is written on the server: the same as
 * `components/ui/input`, without its script.
 */
export function PageInput({ className = '', ...props }: PageInputProps) {
  return <input className={fieldClass(className)} {...props} />
}
