'use client'
import { Button } from './ui/button'
import { routeOf } from '@/zero/shared'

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
  const copy = t[props.kind === 'card' ? 'sticky' : props.kind]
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
        <h2 id={'login-prompt-' + props.kind + '-title'}>{copy.title}</h2>
        <p>{copy.body}</p>
        <div className="login-prompt-actions">
          <a
            className="button-primary"
            href={routeOf('GET /login', {
              query: {
                to:
                  props.kind === 'sticky'
                    ? stickyReturnPath(returnTo())
                    : props.kind === 'card'
                      ? returnTo() + '?sticky=card'
                      : returnTo(),
              },
            })}
          >
            {t.continue}
          </a>
          <Button
            type="button"
            variant="outline"
            data-login-prompt-close=""
            onClick={() => session?.close()}
          >
            {t.close}
          </Button>
        </div>
      </div>
    </dialog>
  )
}
