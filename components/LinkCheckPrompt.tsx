'use client'

import { createSignal, onCleanup, onMount } from '@barefootjs/client'
import {
  linkCheckSession,
  type Destination,
} from '../src/share/link-check-client'

interface LinkCheckPromptProps {
  title: string
  openLabel: string
  cancelLabel: string
}

/** Confirm the address already present on a reader's link. */
export function LinkCheckPrompt(props: LinkCheckPromptProps) {
  const [destination, setDestination] = createSignal<Destination | null>(null)
  let dialog: HTMLDialogElement
  let cancel: HTMLButtonElement
  let session: ReturnType<typeof linkCheckSession> | undefined

  onMount(() => {
    session = linkCheckSession(dialog, cancel, setDestination)
  })
  onCleanup(() => session?.dispose())

  return (
    <dialog
      ref={(element: HTMLElement) => {
        dialog = element as HTMLDialogElement
      }}
      className="link-check"
      aria-modal="true"
      aria-labelledby="link-check-title"
      aria-describedby="link-check-url"
    >
      <div className="link-check-panel">
        <h2 id="link-check-title">{props.title}</h2>
        <p
          className="link-check-url"
          id="link-check-url"
          data-link-check-url=""
        >
          {destination()?.href ?? ''}
        </p>
        <div className="link-check-actions">
          <a
            className="button-primary"
            data-link-check-open=""
            href={destination()?.href}
            rel={destination()?.rel}
            target={destination()?.target}
            onClick={() => session?.follow()}
          >
            {props.openLabel}
          </a>
          <button
            ref={(element: HTMLButtonElement) => {
              cancel = element
            }}
            type="button"
            className="button-secondary"
            data-link-check-close=""
            onClick={() => session?.close()}
          >
            {props.cancelLabel}
          </button>
        </div>
      </div>
    </dialog>
  )
}
