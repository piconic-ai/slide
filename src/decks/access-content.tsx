/** @jsxImportSource hono/jsx */
import { routeOf } from '@/zero/shared'
import { SERVICE_NAME } from '../site/service'

export function loginContent(
  text: Readonly<{ signIn: string; signInLink: string }>,
  returnTo?: string,
) {
  const href = returnTo
    ? routeOf('GET /login', { query: { to: returnTo } })
    : routeOf('GET /login')
  return (
    <>
      <h1>{SERVICE_NAME}</h1>
      <p>{text.signIn}</p>
      <p>
        <a class="button-primary" href={href}>
          {text.signInLink}
        </a>
      </p>
    </>
  )
}

export function missingDeckContent(
  text: Readonly<{ notFound: string; decks: string }>,
) {
  return (
    <>
      <h1>{text.notFound}</h1>
      <p>
        <a href={routeOf('GET /my/slides')}>{text.decks}</a>
      </p>
    </>
  )
}
