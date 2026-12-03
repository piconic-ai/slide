'use client'

import { createSignal } from '@barefootjs/client'

export function CommunityDeleteForm(props: {
  action: string
  handle: string
  label: string
  submit: string
}) {
  const [typed, setTyped] = createSignal('')
  return (
    <form method="post" action={props.action}>
      <label for="community-delete-confirm">{props.label}</label>
      <input
        id="community-delete-confirm"
        name="confirm"
        type="text"
        required
        autocomplete="off"
        {...{ autocapitalize: 'none' }}
        spellcheck={false}
        onInput={(event: Event) =>
          setTyped((event.currentTarget as HTMLInputElement).value)
        }
      />
      <button
        className="button-danger"
        type="submit"
        disabled={typed().trim() !== props.handle}
      >
        {props.submit}
      </button>
    </form>
  )
}
