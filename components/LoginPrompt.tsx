'use client'

import { stickyReturnPath } from '../src/share/path'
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
  let session: ReturnType<typeof loginPromptSession> | undefined
  onMount(() => {
    session = loginPromptSession(dialog, props.kind, props.to, setReturn)
  })
  onCleanup(() => session?.dispose())
  return (
    <dialog
      ref={(element: HTMLElement) => {
        dialog = element as HTMLDialogElement
      }}
      className="login-prompt"
      aria-modal="true"
      aria-labelledby={'login-prompt-' + props.kind + '-title'}
      data-login-prompt-for={props.kind}
      onKeyDown={(event: KeyboardEvent) => session?.cycle(event)}
      onPointerDown={(event: PointerEvent) => session?.press(event.target)}
      onClick={(event: MouseEvent) => session?.release(event.target)}
    >
      <div className="login-prompt-panel">
        <h2 id={'login-prompt-' + props.kind + '-title'}>
          {t[props.kind].title}
        </h2>
        <p>{t[props.kind].body}</p>
        <div className="login-prompt-actions">
          <a
            className="button-primary"
            href={
              '/login?to=' +
              encodeURIComponent(
                props.kind === 'sticky'
                  ? stickyReturnPath(returnTo())
                  : returnTo(),
              )
            }
          >
            {t.continue}
          </a>
          <button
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
