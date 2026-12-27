import { LEAVE_EVENT, type LeaveEvent } from '../drops/leave-event'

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

/**
 * A line of a slide's page around the one field it opens into. `tell` hears
 * whether the field holds what is saved, now and after each change, until the
 * answer is called.
 */
export function bindTextItem(
  item: HTMLDetailsElement,
  id: string,
  tell: (isSaved: boolean) => void,
) {
  const field = item.querySelector<TextField>('#' + id)
  const summary = item.querySelector('summary')
  const giveUp = item.querySelector<HTMLButtonElement>('[data-give-up]')
  const notSaved = item.querySelector<HTMLElement>('[data-not-saved]')
  if (!field || !summary || !giveUp || !notSaved) return () => {}
  const listeners = new AbortController()
  const { signal } = listeners
  // Of the same field, as the browser writes the ends of its lines in its own way.
  const isSaved = () => field.value === field.defaultValue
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
      if (!item.open) return write()
      item.open = false
      goOn()
    },
    { signal },
  )
  field.addEventListener('blur', goOn, { signal })
  giveUp.addEventListener(
    'click',
    () => {
      field.value = field.defaultValue
      // What follows the field hears of it as of anything typed.
      field.dispatchEvent(new Event('input', { bubbles: true }))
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
    if (!field.matches(':focus')) write()
    return true
  }
  const page = item.ownerDocument
  page.addEventListener(
    'submit',
    (event) => {
      // Its own form saves it, and a button in its own line is there to replace it.
      if (event.target === field.form || item.contains(event.submitter)) return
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
