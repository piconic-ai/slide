'use client'

import { createSignal, onCleanup, onMount } from '@barefootjs/client'
import { guardPublicationSubmit } from '../src/publication/submit-client'

export function PublicationSubmit(props: {
  label: string
  className: string
  articleAction?: 'publish' | 'unpublish'
}) {
  const [disabled, setDisabled] = createSignal(false)
  let button: HTMLButtonElement
  let dispose: (() => void) | undefined
  onMount(() => {
    if (button.form) dispose = guardPublicationSubmit(button.form, setDisabled)
  })
  onCleanup(() => dispose?.())
  return (
    <button
      type="submit"
      className={props.className}
      name={props.articleAction ? 'action' : undefined}
      value={props.articleAction}
      disabled={disabled()}
      ref={(element: HTMLButtonElement) => {
        button = element
      }}
    >
      {props.label}
    </button>
  )
}
