export function focusListMemo(
  field: HTMLTextAreaElement | null | undefined,
  memo: string,
) {
  if (!field) return
  field.value = memo
  field.focus()
  field.setSelectionRange(memo.length, memo.length)
}

/**
 * A note that is written lies over the one beside it, which for the last of a row
 * is the one before it (list.css).
 */
export function placeListEditor(entry: Element | null | undefined) {
  const flow = entry?.closest('.note-flow')
  if (!entry || !flow) return
  const { left, width } = entry.getBoundingClientRect()
  const { right } = flow.getBoundingClientRect()
  entry.toggleAttribute('data-end', left + 2 * width > right + 1)
}

/** The menu hangs from the right end of its note, and not past the left of the list. */
export function placeListMenu(note: Element | null | undefined) {
  const flow = note?.closest('.note-flow')
  const menu = note?.querySelector<HTMLElement>('.note-menu')
  if (!flow || !menu) return
  menu.style.setProperty('--note-shift', '0px')
  const past =
    flow.getBoundingClientRect().left - menu.getBoundingClientRect().left
  menu.style.setProperty('--note-shift', Math.max(0, past) + 'px')
}

/** Places anew what is open, after a note of the list changed its room. */
export function placeOpenNotes(entry: Element | null | undefined) {
  const flow = entry?.closest('.note-flow')
  const open = (what: string) =>
    flow?.querySelectorAll(`.note-entry:has(${what}:not([hidden]))`) ?? []
  for (const other of open('textarea')) placeListEditor(other)
  for (const other of open('.note-menu')) placeListMenu(other)
}
