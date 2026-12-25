'use client'

import { Button } from './ui/button'
import { createSignal, onCleanup } from '@barefootjs/client'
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
  let dialog: HTMLDialogElement | undefined
  let session: ReturnType<typeof linkCheckSession> | undefined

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
          <Button
            // The part inside starts last, so its button is here only now.
            ref={(cancel: HTMLButtonElement) => {
              if (dialog)
                session = linkCheckSession(dialog, cancel, setDestination)
            }}
            type="button"
            variant="outline"
            data-link-check-close=""
            onClick={() => session?.close()}
          >
            {props.cancelLabel}
          </Button>
        </div>
      </div>
    </dialog>
  )
}
