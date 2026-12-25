import type { TextareaHTMLAttributes } from '@barefootjs/jsx'
import type { Child } from '../../../types'
import { fieldClass } from '../../../src/site/field-class'

interface PageTextareaProps extends Omit<TextareaHTMLAttributes, 'className'> {
  className?: string
  children?: Child
}

/**
 * The field of many lines on a page that is written on the server, from the
 * BarefootJS registry and drawn as DESIGN.md says. Its text is what it holds:
 * a parser drops a line break right after the tag, so put one before the text
 * that may begin with its own.
 */
export function PageTextarea({
  className = '',
  children,
  ...props
}: PageTextareaProps) {
  return (
    <textarea className={fieldClass(className)} {...props}>
      {children}
    </textarea>
  )
}
