/** The classes of a field: one line, many lines, or a choice from a list. */
export const fieldClass = (className = '') =>
  'text-input' + (className && ' ' + className)

/**
 * The attributes of a field that stands in a `PageField` with a note, or with
 * something wrong: its red line, and what a screen reader reads with it. Give
 * it the same words, or say with `true` that they are there.
 */
export const fieldState = (
  id: string,
  { note, error }: Readonly<{ note?: unknown; error?: unknown }>,
) => ({
  id,
  'aria-invalid': error ? ('true' as const) : undefined,
  'aria-describedby':
    [error && id + '-error', note && id + '-note'].filter(Boolean).join(' ') ||
    undefined,
})
