/** @jsxImportSource hono/jsx */
import { routeOf } from '@/zero/shared'
import { deadEnd } from '../site/dead-end'
import type { Lang } from '../site/i18n'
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

export const missingDeckContent = (
  text: Readonly<{ notFound: string; check: string; decks: string }>,
  lang: Lang,
) =>
  deadEnd({ title: text.notFound, note: text.check }, lang, {
    href: routeOf('GET /my/slides'),
    name: text.decks,
  })
