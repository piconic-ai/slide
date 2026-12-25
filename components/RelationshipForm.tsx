import { PageButton } from './ui/button/server'
import type { Handle } from '../src/share/handle'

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
    <div className="narrow">
      <h1>{props.heading}</h1>
      <p>{props.effect}</p>
      <form method="post" action={props.action}>
        {props.handle && (
          <input type="hidden" name="handle" value={props.handle} />
        )}
        <input type="hidden" name="slide" value={props.back} />
        <PageButton type="submit">{props.submit}</PageButton>
      </form>
      <p>
        <a className="button-secondary" href={props.back}>
          {props.backLabel}
        </a>
      </p>
    </div>
  )
}
