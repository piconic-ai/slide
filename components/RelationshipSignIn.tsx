import { routeOf } from '@/zero/shared'
export function RelationshipSignIn(props: {
  layout: 'narrow' | 'block-confirm'
  heading: string
  explanation: string
  back: string
  signIn: string
  backLabel: string
}) {
  const loginHref = routeOf('GET /login', { query: { to: props.back } })
  return (
    <div className={props.layout}>
      <h1>{props.heading}</h1>
      <p>{props.explanation}</p>
      <p>
        <a className="button-primary" href={loginHref}>
          {props.signIn}
        </a>
      </p>
      <p>
        <a className="button-secondary" href={props.back}>
          {props.backLabel}
        </a>
      </p>
    </div>
  )
}
