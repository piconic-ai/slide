import type { LoginPromptKind } from './login-prompt-text'

/** Links may be rendered by the Worker or added later by the discovery carousel. */
export function loginPromptSession(
  dialog: HTMLDialogElement,
  kind: LoginPromptKind,
  defaultReturn: string,
  setReturn: (path: string) => void,
) {
  let pressedBackdrop = false
  let opener: HTMLElement | null = null
  const events = new AbortController()
  function close() {
    if (!dialog.open) return
    dialog.close()
    if (opener?.isConnected) opener.focus()
    opener = null
  }
  function request(event: MouseEvent) {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      event.shiftKey
    )
      return
    const link =
      event.target instanceof Element
        ? event.target.closest<HTMLAnchorElement>('a[data-login-prompt]')
        : null
    if (
      !link ||
      link.dataset.loginPrompt !== kind ||
      dialog.open ||
      typeof dialog.showModal !== 'function'
    )
      return
    event.preventDefault()
    const details = link.closest<HTMLDetailsElement>('details[data-menu]')
    opener =
      kind === 'card'
        ? link.closest('[role=dialog]')
        : (details?.querySelector('summary') ?? link)
    if (details) details.open = false
    setReturn(
      link.dataset.slide ||
        new URL(link.href).searchParams.get('slide') ||
        defaultReturn,
    )
    dialog.showModal()
    dialog.querySelector('a')?.focus()
  }
  dialog.addEventListener(
    'cancel',
    (event) => {
      event.preventDefault()
      close()
    },
    { signal: events.signal },
  )
  dialog
    .closest('main')
    ?.addEventListener('click', request, { signal: events.signal })
  window.addEventListener(
    'pageshow',
    (event) => {
      if (event.persisted) close()
    },
    { signal: events.signal },
  )
  return {
    close,
    // WebKit may omit links from sequential navigation. Keep both actions reachable.
    cycle(event: KeyboardEvent) {
      if (event.key !== 'Tab') return
      event.preventDefault()
      const signIn = dialog.querySelector('a')
      if (dialog.ownerDocument.activeElement === signIn)
        dialog.querySelector('button')?.focus()
      else signIn?.focus()
    },
    press(target: EventTarget | null) {
      pressedBackdrop = target === dialog
    },
    release(target: EventTarget | null) {
      if (pressedBackdrop && target === dialog) close()
      pressedBackdrop = false
    },
    dispose() {
      events.abort()
      close()
    },
  }
}
