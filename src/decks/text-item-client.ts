import { LEAVE_EVENT, type LeaveEvent } from '../drops/leave-event'
import { GIVE_UP_EVENT } from './give-up-event'

type TextField = HTMLInputElement | HTMLTextAreaElement

/** Whether a press on a link leaves this page, and not for a file or a new tab. */
const leavesByLink = (event: MouseEvent) => {
  const link =
    event.target instanceof Element &&
    event.target.closest<HTMLAnchorElement>('a[href]')
  return (
    !!link &&
    !link.target &&
    link.dataset.bfRouter !== 'false' &&
    !(event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
  )
}

const isTick = (field: TextField): field is HTMLInputElement =>
  field.type === 'checkbox'
const tick = (checked: boolean) => (checked ? 'on' : 'off')
const held = (field: TextField) =>
  isTick(field) ? tick(field.checked) : field.value
/** What is saved of a field: a refused form comes back with what was typed instead. */
const savedOf = (field: TextField) =>
  field.dataset.saved ??
  (isTick(field) ? tick(field.defaultChecked) : field.defaultValue)

/** Puts back what is saved, and takes away what was wrong with what is given up. */
function restore(field: TextField) {
  if (isTick(field)) field.checked = savedOf(field) === 'on'
  else field.value = savedOf(field)
  field.removeAttribute('aria-invalid')
}

/**
 * A line of a page around the fields it opens into. `tell` hears whether they
 * all hold what is saved, now and after each change, until the answer is called.
 */
export function bindTextItem(
  item: HTMLDetailsElement,
  fields: readonly string[],
  tell: (isSaved: boolean) => void,
) {
  const inputs = fields
    .map((id) => item.querySelector<TextField>('#' + id))
    .filter((input): input is TextField => input !== null)
  const [field] = inputs
  const summary = item.querySelector('summary')
  const giveUp = item.querySelector<HTMLButtonElement>('[data-give-up]')
  const notSaved = item.querySelector<HTMLElement>('[data-not-saved]')
  if (
    inputs.length !== fields.length ||
    !field ||
    !summary ||
    !giveUp ||
    !notSaved
  )
    return () => {}
  const listeners = new AbortController()
  const { signal } = listeners
  // Of the same field, as the browser writes the ends of its lines in its own way.
  const isSaved = () => inputs.every((input) => held(input) === savedOf(input))
  const typed = () => {
    if (isSaved()) notSaved.hidden = true
    tell(isSaved())
  }
  /** What is over, and waits to read the page anew until nothing is left to lose. */
  let waiting: (() => void) | undefined
  const goOn = () => {
    const over = waiting
    if (!over || !isSaved()) return
    waiting = undefined
    over()
  }
  const write = () => {
    item.open = true
    if (isTick(field)) return
    field.focus()
    field.setSelectionRange(field.value.length, field.value.length)
  }
  for (const input of inputs) {
    input.addEventListener('input', typed, { signal })
    input.addEventListener('blur', goOn, { signal })
  }
  // Opened here and not by the browser, for the field to be ready at once: a
  // phone shows its keyboard only while the press is being answered.
  summary.addEventListener(
    'click',
    (event) => {
      event.preventDefault()
      if (!item.open) return write()
      item.open = false
      goOn()
    },
    { signal },
  )
  giveUp.addEventListener(
    'click',
    () => {
      inputs.forEach(restore)
      // Its field goes on naming it, and one that is only hidden would be read out.
      for (const id of fields) item.querySelector(`#${id}-error`)?.remove()
      // What follows the field hears of it as of anything typed.
      for (const input of inputs)
        input.dispatchEvent(new Event('input', { bubbles: true }))
      item.dispatchEvent(new Event(GIVE_UP_EVENT))
      // With nothing left to mend, what was said of the refused form is over.
      if (!field.form?.querySelector('.field-error:not([hidden])'))
        page.querySelector('#refused')?.remove()
      item.open = false
      summary.focus()
      goOn()
    },
    { signal },
  )

  // What leaves the page, or reads it anew, would lose what was typed here, and
  // publish the slide without it. So this comes first.
  const saveFirst = (event: Event) => {
    if (event.defaultPrevented || isSaved()) return false
    event.preventDefault()
    notSaved.hidden = false
    if (!inputs.some((input) => input.matches(':focus'))) write()
    return true
  }
  const page = item.ownerDocument
  page.addEventListener(
    'submit',
    (event) => {
      // Its own form saves it, and one button is there to replace what it holds.
      const replaced = event.submitter?.dataset.replaces ?? ''
      if (event.target === field.form || fields.includes(replaced)) return
      saveFirst(event)
    },
    { signal },
  )
  page.addEventListener(
    LEAVE_EVENT,
    (event) => {
      if (saveFirst(event)) waiting = (event as LeaveEvent).detail ?? waiting
    },
    { signal },
  )
  // Ahead of the router, which would follow the link inside the page.
  page.addEventListener(
    'click',
    (event) => {
      if (leavesByLink(event)) saveFirst(event)
    },
    { signal, capture: true },
  )
  giveUp.hidden = false
  // A browser that comes back to the page has kept what was typed.
  typed()
  return () => listeners.abort()
}
