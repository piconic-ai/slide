'use client'

import { Input } from './ui/input'
import { Button } from './ui/button'
import { createSignal } from '@barefootjs/client'

export function CommunityDeleteForm(props: {
  action: string
  handle: string
  /** What stands before and after the handle. */
  label: Readonly<{ before: string; after: string }>
  submit: string
}) {
  const [typed, setTyped] = createSignal('')
  return (
    <form method="post" action={props.action}>
      <div className="field">
        <label for="community-delete-confirm">
          {props.label.before}
          <code>{props.handle}</code>
          {props.label.after}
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
      </div>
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
