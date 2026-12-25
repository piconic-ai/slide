/** The classes of a field: one line, many lines, or a choice from a list. */
export const fieldClass = (className = '') =>
  'text-input' + (className && ' ' + className)
