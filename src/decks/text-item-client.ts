type TextField = HTMLInputElement | HTMLTextAreaElement

/**
 * A line of a slide's page around the one field it opens into. `tell` hears what
 * the field holds, now and after each change, until the answer is called.
 */
export function bindTextItem(
  item: HTMLDetailsElement,
  id: string,
  tell: (typed: string) => void,
) {
  const field = item.querySelector<TextField>('#' + id)
  const summary = item.querySelector('summary')
  const giveUp = item.querySelector<HTMLButtonElement>('[data-give-up]')
  if (!field || !summary || !giveUp) return () => {}
  const listeners = new AbortController()
  const { signal } = listeners
  const typed = () => tell(field.value)
  field.addEventListener('input', typed, { signal })
  // Opened here and not by the browser, for the field to be ready at once: a
  // phone shows its keyboard only while the press is being answered.
  summary.addEventListener(
    'click',
    (event) => {
      event.preventDefault()
      item.open = !item.open
      if (!item.open) return
      field.focus()
      field.setSelectionRange(field.value.length, field.value.length)
    },
    { signal },
  )
  giveUp.addEventListener(
    'click',
    () => {
      field.value = field.defaultValue
      // What follows the field hears of it as of anything typed.
      field.dispatchEvent(new Event('input', { bubbles: true }))
      item.open = false
      summary.focus()
    },
    { signal },
  )
  // Saved from another line: the browser shows what is wrong with this field, and
  // can do so only where the field can be seen.
  field.addEventListener('invalid', () => void (item.open = true), { signal })
  giveUp.hidden = false
  // A browser that comes back to the page has kept what was typed.
  typed()
  return () => listeners.abort()
}
