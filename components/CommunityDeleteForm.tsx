'use client'

import { Input } from './ui/input'
import { Button } from './ui/button'
import { createSignal } from '@barefootjs/client'

export function CommunityDeleteForm(props: {
  action: string
  handle: string
  /** What stands before and after the handle. */
  label: readonly string[]
  submit: string
}) {
  const [typed, setTyped] = createSignal('')
  return (
    <form method="post" action={props.action}>
      <label for="community-delete-confirm">
        {props.label[0]}
        <code>{props.handle}</code>
        {props.label[1]}
      </label>
      <Input
        id="community-delete-confirm"
        name="confirm"
        type="text"
        required
        autocomplete="off"
        autocapitalize="none"
        spellcheck={false}
        onInput={(event: Event) =>
          setTyped((event.currentTarget as HTMLInputElement).value)
        }
      />
      <Button
        variant="destructive"
        type="submit"
        disabled={typed().trim() !== props.handle}
      >
        {props.submit}
      </Button>
    </form>
  )
}
