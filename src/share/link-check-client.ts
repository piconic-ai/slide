export type Destination = { href: string; rel: string; target?: string }

/** One reader's confirmation dialog and the links in its page region. */
export function linkCheckSession(
  dialog: HTMLDialogElement,
  cancel: HTMLButtonElement,
  setDestination: (value: Destination | null) => void,
) {
  let opener: HTMLAnchorElement | undefined
  let closeTimer: ReturnType<typeof setTimeout> | undefined
  let openedAt = 0
  let pressedBackdrop = false
  let pressedEarly = false

  function close() {
    clearTimeout(closeTimer)
    if (!dialog.open) return
    dialog.close()
    if (opener?.isConnected) opener.focus()
    opener = undefined
    setDestination(null)
  }

  function request(event: MouseEvent) {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return
    const link =
      event.target instanceof Element
        ? event.target.closest<HTMLAnchorElement>('a[data-link-check]')
        : null
    const href = link?.getAttribute('href')
    if (!link || !href || dialog.open) return
    event.preventDefault()
    opener = link
    setDestination({
      href,
      rel: link.rel,
      target: link.target === '_blank' ? '_blank' : undefined,
    })
    openedAt = performance.now()
    pressedBackdrop = false
    pressedEarly = false
    dialog.showModal()
    cancel.focus()
  }

  function capturePress(event: MouseEvent) {
    if (!pressedEarly || event.detail === 0) return
    pressedEarly = false
    pressedBackdrop = false
    event.preventDefault()
    event.stopImmediatePropagation()
  }

  function keydown(event: KeyboardEvent) {
    if (event.key !== 'Tab') return
    // WebKit may omit links from the native tab order.
    event.preventDefault()
    if (document.activeElement === cancel) dialog.querySelector('a')?.focus()
    else cancel.focus()
  }

  const listeners = new AbortController()
  const options = { signal: listeners.signal }
  dialog.closest('main')?.addEventListener('click', request, options)
  dialog.addEventListener('keydown', keydown, options)
  dialog.addEventListener(
    'pointerdown',
    (event) => {
      pressedBackdrop = event.target === dialog
      pressedEarly = performance.now() - openedAt < 500
    },
    options,
  )
  dialog.addEventListener('click', capturePress, { ...options, capture: true })
  dialog.addEventListener(
    'click',
    (event) => {
      if (event.target === dialog && pressedBackdrop) close()
      pressedBackdrop = false
    },
    options,
  )
  dialog.addEventListener(
    'cancel',
    (event) => {
      event.preventDefault()
      close()
    },
    options,
  )
  window.addEventListener(
    'pageshow',
    (event) => {
      if (event.persisted) close()
    },
    options,
  )

  return {
    close,
    follow() {
      closeTimer = setTimeout(close, 0)
    },
    dispose() {
      listeners.abort()
      close()
    },
  }
}
