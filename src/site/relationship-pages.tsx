/** @jsxImportSource hono/jsx */
import type { Handle } from '../share/handle'

/** A reader can confirm the action and return to the page they came from. */
export function RelationshipForm(props: {
  heading: string
  effect: string
  action: string
  handle?: Handle
  back: string
  submit: string
  backLabel: string
}) {
  return (
    <div class="narrow">
      <h1>{props.heading}</h1>
      <p>{props.effect}</p>
      <form method="post" action={props.action}>
        {props.handle && (
          <input type="hidden" name="handle" value={props.handle} />
        )}
        <input type="hidden" name="slide" value={props.back} />
        <button class="button-primary" type="submit">
          {props.submit}
        </button>
      </form>
      <p>
        <a class="button-secondary" href={props.back}>
          {props.backLabel}
        </a>
      </p>
    </div>
  )
}

export function RelationshipSignIn(props: {
  class: 'narrow' | 'block-confirm'
  heading: string
  explanation: string
  back: string
  signIn: string
  backLabel: string
}) {
  return (
    <div class={props.class}>
      <h1>{props.heading}</h1>
      <p>{props.explanation}</p>
      <p>
        <a
          class="button-primary"
          href={`/login?to=${encodeURIComponent(props.back)}`}
        >
          {props.signIn}
        </a>
      </p>
      <p>
        <a class="button-secondary" href={props.back}>
          {props.backLabel}
        </a>
      </p>
    </div>
  )
}
