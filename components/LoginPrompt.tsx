'use client'

import { createSignal, onCleanup, onMount } from '@barefootjs/client'
import { loginPromptSession } from '../src/site/login-prompt-client'
import {
  loginPromptText,
  type LoginPromptKind,
} from '../src/site/login-prompt-text'
import type { Lang } from '../src/site/i18n'

interface LoginPromptProps {
  kind: LoginPromptKind
  to: string
  lang: Lang
}

export function LoginPrompt(props: LoginPromptProps) {
  const t = loginPromptText[props.lang]
  const [returnTo, setReturn] = createSignal(props.to)
  let dialog: HTMLDialogElement
  let signIn: HTMLAnchorElement
  let closeButton: HTMLButtonElement
  let pressedBackdrop = false
  let session: ReturnType<typeof loginPromptSession> | undefined
  onMount(() => {
    session = loginPromptSession(dialog, props.kind, props.to, setReturn)
  })
  onCleanup(() => session?.dispose())
  // Keep both actions in the tab order, including WebKit with link tabbing off.
  function cycle(event: KeyboardEvent) {
    if (event.key !== 'Tab') return
    event.preventDefault()
    if (document.activeElement === signIn) closeButton.focus()
    else signIn.focus()
  }
  return (
    <dialog
      ref={(element: HTMLElement) => {
        dialog = element as HTMLDialogElement
      }}
      className="login-prompt"
      aria-modal="true"
      aria-labelledby={'login-prompt-' + props.kind + '-title'}
      data-login-prompt-for={props.kind}
      onKeyDown={cycle}
      onPointerDown={(event: PointerEvent) => {
        pressedBackdrop = event.target === dialog
      }}
      onClick={(event: MouseEvent) => {
        if (pressedBackdrop && event.target === dialog) session?.close()
        pressedBackdrop = false
      }}
    >
      <div className="login-prompt-panel">
        <h2 id={'login-prompt-' + props.kind + '-title'}>
          {t[props.kind].title}
        </h2>
        <p>{t[props.kind].body}</p>
        <div className="login-prompt-actions">
          <a
            ref={(el: HTMLAnchorElement) => {
              signIn = el
            }}
            className="button-primary"
            href={'/login?to=' + encodeURIComponent(returnTo())}
          >
            {t.continue}
          </a>
          <button
            ref={(el: HTMLButtonElement) => {
              closeButton = el
            }}
            type="button"
            className="button-secondary"
            data-login-prompt-close=""
            onClick={() => session?.close()}
          >
            {t.close}
          </button>
        </div>
      </div>
    </dialog>
  )
}
