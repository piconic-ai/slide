import { TAKE_FILES_EVENT } from '../drops/take-files'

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
  const notSaved = item.querySelector<HTMLElement>('[data-not-saved]')
  if (!field || !summary || !giveUp || !notSaved) return () => {}
  const listeners = new AbortController()
  const { signal } = listeners
  const isSaved = () => field.value === field.defaultValue
  const typed = () => {
    if (isSaved()) notSaved.hidden = true
    // The browser asks for it before anything is sent, in the words of the service.
    const { ifBlank } = field.dataset
    if (ifBlank) field.setCustomValidity(field.value.trim() ? '' : ifBlank)
    tell(field.value)
  }
  const write = () => {
    item.open = true
    field.focus()
    field.setSelectionRange(field.value.length, field.value.length)
  }
  field.addEventListener('input', typed, { signal })
  // Opened here and not by the browser, for the field to be ready at once: a
  // phone shows its keyboard only while the press is being answered.
  summary.addEventListener(
    'click',
    (event) => {
      event.preventDefault()
      if (item.open) item.open = false
      else write()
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
  // What else is sent from the page brings it back without what was typed here,
  // and publishes the slide without it. So this comes first. Its own form saves
  // it, and a button in its own line is there to replace it.
  const saveFirst = (event: Event) => {
    if (event.defaultPrevented || isSaved()) return
    if (event.target === field.form) return
    if (event instanceof SubmitEvent && item.contains(event.submitter)) return
    event.preventDefault()
    notSaved.hidden = false
    write()
  }
  const editor = item.closest('[data-deck-editor]')
  editor?.addEventListener('submit', saveFirst, { signal })
  editor?.addEventListener(TAKE_FILES_EVENT, saveFirst, { signal })
  giveUp.hidden = false
  // A browser that comes back to the page has kept what was typed.
  typed()
  return () => listeners.abort()
}
