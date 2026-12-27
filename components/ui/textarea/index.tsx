'use client'

import type { TextareaHTMLAttributes } from '@barefootjs/jsx'
import { fieldClass } from '../../../src/site/field'

interface TextareaProps extends Omit<TextareaHTMLAttributes, 'className'> {
  className?: string
}

/**
 * The field of many lines of a `'use client'` part, from the BarefootJS registry and
 * drawn as DESIGN.md says. A page without state takes `./server`.
 */
function Textarea({ className = '', ...props }: TextareaProps) {
  return <textarea className={fieldClass(className)} {...props} />
}

export { Textarea }
export type { TextareaProps }
