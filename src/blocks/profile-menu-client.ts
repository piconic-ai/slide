/** Let the native disclosure own open/closed; only synchronize the enhanced menu behavior. */
export function observeProfileMenu(
  menu: HTMLDetailsElement,
  summary: HTMLElement,
  setExpanded: (value: boolean) => void,
) {
  const events = new AbortController()
  const options = { signal: events.signal }
  const document = menu.ownerDocument
  function changed() {
    setExpanded(menu.open)
    if (menu.open) {
      for (const peer of document.querySelectorAll<HTMLDetailsElement>(
        'details[data-menu][open]',
      ))
        peer.open = false
    }
  }
  changed()
  menu.addEventListener('toggle', changed, options)
  document.addEventListener(
    'click',
    (event) => {
      if (
        menu.open &&
        event.target instanceof Node &&
        !menu.contains(event.target)
      )
        menu.open = false
    },
    options,
  )
  document.addEventListener(
    'keydown',
    (event) => {
      if (menu.open && event.key === 'Escape') {
        menu.open = false
        summary.focus()
      }
    },
    options,
  )
  return () => events.abort()
}
