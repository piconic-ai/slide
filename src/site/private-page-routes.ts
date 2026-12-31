import type { Context } from 'hono'
import {
  PAGE_POLICY,
  accountTitles,
  deckTitles,
  notFoundBody,
  signInPrompt,
} from '../decks/pages'
import { langOf } from './lang'
import { servicePage } from './service-page'
import type { PageWidth } from './shell'

/**
 * A signed-in page of the service. All service pages use the service's
 * stylesheet alone. None allow inline styles.
 */
export async function privatePage(
  c: Context,
  title: string,
  body: Parameters<typeof servicePage>[2],
  status: 200 | 400 | 401 | 404 | 409 | 413 | 429 | 503 = 200,
  width: PageWidth = 'wide',
  policy = PAGE_POLICY,
  options?: Parameters<typeof servicePage>[4],
) {
  c.header(
    'Content-Security-Policy',
    policy.replace("style-src 'unsafe-inline'", "style-src 'self'"),
  )
  c.header('Referrer-Policy', 'no-referrer')
  c.header('Cache-Control', 'private, no-store')
  return c.html(await servicePage(c, title, body, width, options), status)
}

/** The shared document for protected forms when identity or access is missing. */
export function privateAccessPage(c: Context, reason: 'sign-in' | 'not-found') {
  const lang = langOf(c)
  if (reason === 'sign-in')
    return privatePage(
      c,
      accountTitles(lang).signInTitle,
      signInPrompt(lang),
      401,
    )
  return privatePage(c, deckTitles(lang).notFoundTitle, notFoundBody(lang), 404)
}
