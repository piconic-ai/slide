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
  if (!field || !summary) return () => {}
  // The form of the other line sends this field too. It sends what was typed, so
  // that saving there loses nothing here; an empty title is never sent.
  const twin = item.parentElement?.querySelector<HTMLInputElement>(
    `input[type="hidden"][name="${field.name}"]`,
  )
  const hold = (value: string) => {
    tell(value)
    if (twin)
      twin.value = field.required && !value.trim() ? field.defaultValue : value
  }
  const typed = () => hold(field.value)
  // Opened here and not by the browser, for the field to be ready at once: a
  // phone shows its keyboard only while the press is being answered.
  const press = (event: Event) => {
    event.preventDefault()
    item.open = !item.open
    if (!item.open) return
    field.focus()
    field.setSelectionRange(field.value.length, field.value.length)
  }
  const giveUp = () => {
    hold(field.defaultValue)
    item.open = false
    summary.focus()
  }
  summary.addEventListener('click', press)
  item.addEventListener('input', typed)
  item.addEventListener('reset', giveUp)
  // A browser that comes back to the page has kept what was typed.
  typed()
  return () => {
    summary.removeEventListener('click', press)
    item.removeEventListener('input', typed)
    item.removeEventListener('reset', giveUp)
  }
}
