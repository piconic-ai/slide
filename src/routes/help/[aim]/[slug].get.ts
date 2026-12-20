import { defineHandler } from '@/zero/server'
import { z } from 'zod'
import { signupModeOf } from '../../../auth/signup-mode'
import { recordFrom } from '../../../metrics/record-routes'
import { langOf } from '../../../site/lang'
import { findArticle } from '../../../help/catalog'
import { HELP_PAGE_POLICY, helpArticlePage } from '../../../help/pages'
import { viewOf, View, views, pageHeaders } from '../../../help/shared-routes'

export const early = true

export default defineHandler({
  param: z.object({ aim: z.string(), slug: z.string() }),
})(async (c, { param }) => {
  const view = viewOf(c)
  const entry = findArticle(view.catalog, param.aim, param.slug)
  if (!entry) return c.notFound()
  recordFrom(c, {
    name: 'help_article_viewed',
    article: `${param.aim}/${param.slug}`,
  })
  const url = new URL(c.req.url)
  const lang = langOf(c)
  const mode = signupModeOf(c.env.OPEN_SIGNUP)
  const body = await c.env.ASSETS.fetch(
    new URL('/_help/' + mode + '/' + lang + '/' + entry.key + '.txt', url),
  )
    .then((asset) => (asset.status === 200 ? asset.text() : undefined))
    .catch(() => undefined)
  return c.html(
    await helpArticlePage(c, entry, view.catalog, view.numbers, body),
    200,
    pageHeaders(c.env.PUBLIC_ORIGIN, url, HELP_PAGE_POLICY),
  )
})
