import { defineHandler } from '@/zero/server'
import { recordFrom } from '../../metrics/record-routes'
import { langOf } from '../../site/lang'
import {
  HELP_SEARCH_PAGE_POLICY,
  helpEntryPage,
  helpSearchPage,
} from '../../help/pages'
import { HELP_QUERY_PARAM } from '../../help/paths'
import { parseQuery, searchHelp } from '../../help/search'
import { viewOf, View, views, pageHeaders } from '../../help/shared-routes'

export const early = true

export default defineHandler(async (c) => {
  const url = new URL(c.req.url)
  const lang = langOf(c)
  const query = parseQuery(c.req.query(HELP_QUERY_PARAM))
  const view = viewOf(c)
  if (query.kind === 'empty')
    return c.html(
      await helpEntryPage(c, view.catalog),
      200,
      pageHeaders(c.env.PUBLIC_ORIGIN, url, HELP_SEARCH_PAGE_POLICY),
    )
  const hits = searchHelp(await view.index(), query, lang)
  // Only the words that found nothing are kept, to see what is missing.
  if (hits.length === 0)
    recordFrom(c, { name: 'help_search_empty', term: query.shown })
  // A page of results is no page to list: it is not given alternates either.
  return c.html(await helpSearchPage(c, query, hits), 200, {
    'Content-Security-Policy': HELP_SEARCH_PAGE_POLICY,
    'X-Robots-Tag': 'noindex',
  })
})
