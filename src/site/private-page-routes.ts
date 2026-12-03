import type { Context } from 'hono'
import type { JSXNode } from 'hono/jsx'
import type { HtmlEscapedString } from 'hono/utils/html'
import { PAGE_POLICY } from '../decks/pages'
import { servicePage } from './service-page'
import type { PageWidth } from './shell'

export async function privatePage(
  c: Context,
  title: string,
  body: JSXNode | HtmlEscapedString | Promise<HtmlEscapedString>,
  status: 200 | 400 | 401 = 200,
  width: PageWidth = 'wide',
  policy = PAGE_POLICY,
) {
  c.header(
    'Content-Security-Policy',
    policy.replace(
      "style-src 'unsafe-inline'",
      "style-src 'self' 'unsafe-inline'",
    ),
  )
  c.header('Referrer-Policy', 'no-referrer')
  c.header('Cache-Control', 'private, no-store')
  return c.html(await servicePage(c, title, body, width), status)
}
