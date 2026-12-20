import type { Context } from 'hono'
import { helpArticleOfReferrer } from '../metrics/help-referrer'
import { recordFrom } from '../metrics/record-routes'
import { LEGAL_PAGE_POLICY, legalPage, contactPage } from './legal-pages'
import type { legalKinds } from './legal-paths'

export async function legalResponse(
  c: Context<{ Bindings: Env }>,
  kind: (typeof legalKinds)[number],
) {
  // Someone who came to the contact page from a help article did not find
  // the answer there (F40-AC13).
  const article =
    kind === 'contact'
      ? helpArticleOfReferrer(c.req.header('Referer'), c.env.PUBLIC_ORIGIN)
      : null
  if (article) recordFrom(c, { name: 'help_to_contact', article })
  return c.html(
    kind === 'contact'
      ? await contactPage(c)
      : await legalPage(c, kind, c.env.ASSETS),
    200,
    {
      'Content-Security-Policy': LEGAL_PAGE_POLICY,
    },
  )
}
