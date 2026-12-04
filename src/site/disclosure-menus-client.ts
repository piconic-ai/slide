/** Native details own open/closed. The current document coordinates their focus and dismissal. */
export function mountDisclosureMenus(doc: Document, host: Window) {
  const events = new AbortController()
  const options = { signal: events.signal }
  const openMenus = () =>
    doc.querySelectorAll<HTMLDetailsElement>('details[data-menu][open]')
  const closeOthers = (keep?: HTMLDetailsElement) => {
    for (const menu of openMenus()) {
      if (menu !== keep) menu.open = false
    }
  }
  const sync = (menu: HTMLDetailsElement) => {
    menu
      .querySelector('summary')
      ?.setAttribute('aria-expanded', String(menu.open))
    if (menu.open) closeOthers(menu)
  }
  for (const menu of doc.querySelectorAll<HTMLDetailsElement>(
    'details[data-menu]',
  ))
    sync(menu)
  doc.addEventListener(
    'toggle',
    (event) => {
      const menu = event.target
      if (menu instanceof HTMLDetailsElement && menu.matches('[data-menu]'))
        sync(menu)
    },
    { ...options, capture: true },
  )
  doc.addEventListener(
    'click',
    (event) => {
      const target = event.target
      if (target instanceof Node) {
        for (const menu of openMenus())
          if (!menu.contains(target)) menu.open = false
      }
    },
    options,
  )
  doc.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Escape') return
      for (const menu of openMenus()) {
        menu.open = false
        menu.querySelector('summary')?.focus()
      }
    },
    options,
  )
  let blurTimer: number | undefined
  const cancelBlur = () => host.clearTimeout(blurTimer)
  host.addEventListener(
    'blur',
    () => {
      cancelBlur()
      // Firefox updates activeElement after the parent window loses focus to the frame.
      blurTimer = host.setTimeout(() => {
        if (doc.activeElement instanceof HTMLIFrameElement) closeOthers()
      }, 0)
    },
    options,
  )
  host.addEventListener('pagehide', cancelBlur, options)
  return () => {
    cancelBlur()
    events.abort()
  }
}
